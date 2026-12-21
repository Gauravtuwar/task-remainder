import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { processAssistantCommand } from "@/lib/assistant";
import { checkRateLimitPersistent } from "@/lib/rate-limit";
import { assistantQuerySchema } from "@/lib/validation";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const rate = await checkRateLimitPersistent(`assistant:${auth.user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return jsonError(
      `Too many assistant requests. Please wait ${rate.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = assistantQuerySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Please enter a valid command.", 400);
  }

  const tz =
    auth.user.profile.timezone && auth.user.profile.timezone !== "UTC"
      ? auth.user.profile.timezone
      : parsed.data.timezone || auth.user.profile.timezone || "UTC";

  const result = await processAssistantCommand({
    userId: auth.user.id,
    fullName: auth.user.profile.fullName,
    timezone: tz,
    message: parsed.data.message,
  });

  return NextResponse.json(result);
}
