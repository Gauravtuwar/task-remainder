import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { updateActivitySession } from "@/lib/db/gamification-repo";
import { activityActionSchema } from "@/lib/validation";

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

  const parsed = activityActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid activity action.", 400);
  }

  const result = await updateActivitySession(auth.user.id, id, parsed.data.action, {
    elapsedDeltaSeconds: parsed.data.elapsedDeltaSeconds,
    windowFocused: parsed.data.windowFocused,
    confirmCompletion: parsed.data.confirmCompletion,
  });

  if (!result.session) {
    return jsonError(result.error || "Activity session not found.", 404);
  }
  if (result.error) {
    return jsonError(result.error, 400);
  }

  return NextResponse.json({
    session: result.session,
    gemsAwarded: result.gemsAwarded,
  });
}
