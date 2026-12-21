import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { findOverlappingTasks } from "@/lib/dates";
import {
  createTaskWithRecurrence,
  getIdempotencyKeyResult,
  listCategories,
  listTasks,
  saveIdempotencyKeyResult,
} from "@/lib/db/repository";
import { reportSlowEndpoint } from "@/lib/observability";
import { taskCreateSchema } from "@/lib/validation";

const TASK_IDEMPOTENCY_TTL_MS = 120_000;
const recentIdempotencyResults = new Map<
  string,
  { expiresAt: number; body: Record<string, unknown> }
>();
const inFlightIdempotency = new Map<
  string,
  Promise<{ statusCode: number; body: Record<string, unknown> }>
>();

function pruneIdempotencyCache(now: number): void {
  for (const [k, v] of recentIdempotencyResults.entries()) {
    if (v.expiresAt <= now) recentIdempotencyResults.delete(k);
  }
  while (recentIdempotencyResults.size > 1000) {
    const first = recentIdempotencyResults.keys().next().value;
    if (first === undefined) break;
    recentIdempotencyResults.delete(first);
  }
}

export async function GET(request: Request) {
  const startedAt = performance.now();
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const filter = (url.searchParams.get("filter") || "all") as
    | "all"
    | "today"
    | "tomorrow"
    | "week"
    | "completed"
    | "pending"
    | "overdue";
  const category = url.searchParams.get("category") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const search = url.searchParams.get("search") || undefined;
  const fromDate = url.searchParams.get("fromDate") || undefined;
  const toDate = url.searchParams.get("toDate") || undefined;

  const [tasks, categories] = await Promise.all([
    listTasks(auth.user.id, {
      filter,
      category,
      priority,
      search,
      fromDate,
      toDate,
      timezone: auth.user.profile.timezone,
    }),
    listCategories(auth.user.id),
  ]);
  reportSlowEndpoint("/api/tasks", startedAt);

  return NextResponse.json({ tasks, categories });
}

export async function POST(request: Request) {
  const startedAt = performance.now();
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const rawIdemKey = request.headers.get("x-idempotency-key")?.trim().slice(0, 100);
  const cacheKey = rawIdemKey ? `task:${auth.user.id}:${rawIdemKey}` : null;
  if (cacheKey) {
    const inFlight = inFlightIdempotency.get(cacheKey);
    if (inFlight) {
      const coalesced = await inFlight;
      return NextResponse.json(coalesced.body, { status: coalesced.statusCode });
    }
    const cached = recentIdempotencyResults.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json(cached.body, { status: 201 });
    }
    const persisted = await getIdempotencyKeyResult(cacheKey);
    if (persisted) {
      return NextResponse.json(persisted.body, { status: persisted.statusCode });
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = taskCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid task details.", 400);
  }

  const data = parsed.data;
  if (data.startTime && data.endTime && data.endTime < data.startTime) {
    return jsonError("End time must be after start time.", 400);
  }

  const reminderOffset =
    data.reminderOffsetMinutes !== undefined
      ? data.reminderOffsetMinutes
      : auth.user.preferences.defaultReminderMinutes;

  const executeCreate = async (): Promise<{ statusCode: number; body: Record<string, unknown> }> => {
    const sameDayTasks = data.startTime
      ? await listTasks(auth.user.id, {
          filter: "pending",
          fromDate: data.scheduledDate,
          toDate: data.scheduledDate,
          timezone: data.timezone || auth.user.profile.timezone || "UTC",
        })
      : [];
    const conflicts = data.startTime
      ? findOverlappingTasks(
          {
            scheduledDate: data.scheduledDate,
            startTime: data.startTime,
            endTime: data.endTime,
          },
          sameDayTasks,
        )
      : [];

    const created = await createTaskWithRecurrence(auth.user.id, {
      ...data,
      timezone: data.timezone || auth.user.profile.timezone || "UTC",
      reminderOffsetMinutes: reminderOffset,
      recurrence: data.recurrence
        ? {
            ...data.recurrence,
            dayOfMonth: data.recurrence.dayOfMonth ?? null,
            monthOfYear: data.recurrence.monthOfYear ?? null,
            endDate: data.recurrence.endDate ?? null,
            countLimit: data.recurrence.countLimit ?? null,
          }
        : null,
    });

    return {
      statusCode: 201,
      body: { task: created[0], tasks: created, conflicts },
    };
  };

  let result: { statusCode: number; body: Record<string, unknown> };
  if (cacheKey) {
    const promise = executeCreate();
    inFlightIdempotency.set(cacheKey, promise);
    try {
      result = await promise;
      const now = Date.now();
      if (recentIdempotencyResults.size > 500) pruneIdempotencyCache(now);
      recentIdempotencyResults.set(cacheKey, {
        expiresAt: now + TASK_IDEMPOTENCY_TTL_MS,
        body: result.body,
      });
      await saveIdempotencyKeyResult(cacheKey, result.statusCode, result.body, TASK_IDEMPOTENCY_TTL_MS);
    } finally {
      inFlightIdempotency.delete(cacheKey);
    }
  } else {
    result = await executeCreate();
  }

  reportSlowEndpoint("/api/tasks#POST", startedAt);
  return NextResponse.json(result.body, { status: result.statusCode });
}
