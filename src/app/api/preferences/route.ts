import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { updatePreferences } from "@/lib/db/repository";
import { preferencesUpdateSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  return NextResponse.json({ preferences: auth.user.preferences });
}

export async function PATCH(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = preferencesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid preferences.", 400);
  }

  const preferences = await updatePreferences(auth.user.id, parsed.data);
  return NextResponse.json({ preferences });
}
