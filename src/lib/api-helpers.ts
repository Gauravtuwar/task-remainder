import { NextResponse } from "next/server";
import { getCurrentUser } from "./auth";
import { verifySameOriginRequest } from "./security";
import type { AuthenticatedSessionUser } from "@/types/seasona";

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function requireAuthenticatedUser(
  request: Request,
): Promise<{ user: AuthenticatedSessionUser } | { response: NextResponse }> {
  if (!verifySameOriginRequest(request)) {
    return { response: jsonError("Cross-origin request rejected.", 403) };
  }
  const user = await getCurrentUser();
  if (!user) {
    return { response: jsonError("Authentication required.", 401) };
  }
  return { user };
}
