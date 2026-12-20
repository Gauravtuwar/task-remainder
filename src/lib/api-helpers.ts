import { NextResponse } from "next/server";
import { attachClearedSessionCookieToResponse, getCurrentUserWithStatus } from "./auth";
import { verifySameOriginRequest } from "./security";
import type { AuthenticatedSessionUser } from "@/types/seasona";

const PASSIVE_ACTIVITY_GET_PATHS = new Set([
  "/api/auth/me",
  "/api/notifications",
  "/api/streak",
  "/api/weather",
  "/api/widget",
]);

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function requireAuthenticatedUser(
  request: Request,
): Promise<{ user: AuthenticatedSessionUser } | { response: NextResponse }> {
  if (!verifySameOriginRequest(request)) {
    return { response: jsonError("Cross-origin request rejected.", 403) };
  }
  let isPassiveGet = false;
  try {
    const pathname = new URL(request.url).pathname;
    isPassiveGet =
      request.method.toUpperCase() === "GET" &&
      PASSIVE_ACTIVITY_GET_PATHS.has(pathname);
  } catch {
    isPassiveGet = false;
  }

  const status = await getCurrentUserWithStatus({ touchActivity: !isPassiveGet });
  if (!status.user) {
    const response = jsonError(
      status.expired
        ? "Your session expired due to inactivity or age. Please log in again."
        : "Authentication required.",
      401,
      status.expired
        ? { sessionExpired: true, reason: status.expiredReason }
        : undefined,
    );
    if (status.hadCookie) {
      attachClearedSessionCookieToResponse(response, request);
    }
    return { response };
  }
  return { user: status.user };
}
