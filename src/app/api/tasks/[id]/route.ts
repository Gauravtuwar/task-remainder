import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { findOverlappingTasks } from "@/lib/dates";
import {
  deleteTaskById,
  getTaskById,
  listTaskHistory,
  listTasks,
  TaskConflictError,
  TaskVerificationError,
  updateTaskById,
} from "@/lib/db/repository";
import { reportSlowEndpoint } from "@/lib/observability";
import { taskUpdateSchema } from "@/lib/validation";
import type { RecurrenceEditScope } from "@/types/seasona";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;
  const task = await getTaskById(auth.user.id, id);
  if (!task) return jsonError("Task not found.", 404);
  const history = await listTaskHistory(auth.user.id, id);
  return NextResponse.json({ task, history });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const startedAt = performance.now();
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = taskUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid task update.", 400);
  }

  const scheduleTouched =
    parsed.data.scheduledDate !== undefined ||
    parsed.data.startTime !== undefined ||
    parsed.data.endTime !== undefined;

  try {
    const updated = await updateTaskById(auth.user.id, id, parsed.data);
    if (!updated) return jsonError("Task not found.", 404);

    let conflicts: ReturnType<typeof findOverlappingTasks> = [];
    if (scheduleTouched && updated.status === "pending" && updated.startTime) {
      const sameDayPending = await listTasks(auth.user.id, {
        filter: "pending",
        fromDate: updated.scheduledDate,
        toDate: updated.scheduledDate,
        timezone: auth.user.profile.timezone,
      });
      conflicts = findOverlappingTasks(
        {
          id,
          scheduledDate: updated.scheduledDate,
          startTime: updated.startTime,
          endTime: updated.endTime,
        },
        sameDayPending,
      );
    }

    reportSlowEndpoint("/api/tasks/[id] PATCH", startedAt);
    return NextResponse.json({ task: updated, conflicts });
  } catch (err) {
    if (err instanceof TaskConflictError) {
      return NextResponse.json(
        {
          error: err.message,
          conflict: true,
          currentUpdatedAt: err.currentUpdatedAt,
        },
        { status: 409 },
      );
    }
    if (err instanceof TaskVerificationError) {
      return NextResponse.json(
        {
          error: err.message,
          requiresVerification: true,
          verificationMethod: err.verificationMethod,
        },
        { status: 400 },
      );
    }
    throw err;
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const url = new URL(request.url);
  const scope = (url.searchParams.get("scope") || "this_only") as RecurrenceEditScope;

  const deleted = await deleteTaskById(auth.user.id, id, scope);
  if (!deleted) return jsonError("Task not found.", 404);
  return NextResponse.json({ message: "Task deleted." });
}
