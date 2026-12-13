import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { findOverlappingTasks } from "@/lib/dates";
import {
  createTaskWithRecurrence,
  listCategories,
  listTasks,
} from "@/lib/db/repository";
import { taskCreateSchema } from "@/lib/validation";

export async function GET(request: Request) {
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

  const tasks = await listTasks(auth.user.id, {
    filter,
    category,
    priority,
    search,
    fromDate,
    toDate,
    timezone: auth.user.profile.timezone,
  });
  const categories = await listCategories(auth.user.id);

  return NextResponse.json({ tasks, categories });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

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

  const existingTasks = await listTasks(auth.user.id, { filter: "pending" });
  const conflicts = findOverlappingTasks(
    {
      scheduledDate: data.scheduledDate,
      startTime: data.startTime,
      endTime: data.endTime,
    },
    existingTasks,
  );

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

  return NextResponse.json({ task: created[0], tasks: created, conflicts }, { status: 201 });
}
