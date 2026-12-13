import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { findOverlappingTasks } from "@/lib/dates";
import { applyReminderAction, getTaskById, listTasks, TaskVerificationError } from "@/lib/db/repository";
import { reminderActionSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = reminderActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid task action.", 400);
  }

  const url = new URL(request.url);
  const notificationId = url.searchParams.get("notificationId") || undefined;

  const existing = await getTaskById(auth.user.id, id);
  if (!existing) {
    return jsonError("Task not found.", 404);
  }

  let result: Awaited<ReturnType<typeof applyReminderAction>>;
  try {
    result = await applyReminderAction(auth.user.id, id, parsed.data.action, {
      notificationId,
      scheduledDate: parsed.data.scheduledDate,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
    });
  } catch (err) {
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

  if (!result.task) {
    return jsonError("Task not found.", 404);
  }

  const conflicts =
    result.task.status === "pending"
      ? findOverlappingTasks(result.task, await listTasks(auth.user.id, { filter: "pending" }))
      : [];

  return NextResponse.json({ ...result, conflicts });
}
