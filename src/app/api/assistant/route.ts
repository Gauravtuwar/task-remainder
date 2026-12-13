import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { processAssistantCommand } from "@/lib/assistant";
import { assistantQuerySchema } from "@/lib/validation";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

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
