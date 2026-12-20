import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  attachClearedSessionCookieToResponse,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  listUserActiveSessions,
  MAX_ACTIVE_DEVICES_PER_USER,
  revokeUserSessionById,
} from "@/lib/db/repository";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const sessions = await listUserActiveSessions(auth.user.id, rawToken);

  return NextResponse.json({
    sessions,
    maxDevices: MAX_ACTIVE_DEVICES_PER_USER,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  let sessionId = url.searchParams.get("id")?.trim() || "";
  if (!sessionId) {
    try {
      const body = (await request.json()) as { id?: string };
      sessionId = body.id?.trim() || "";
    } catch {
      sessionId = "";
    }
  }

  if (!sessionId) {
    return jsonError("Missing session id.", 400);
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const sessions = await listUserActiveSessions(auth.user.id, rawToken);
  const target = sessions.find((s) => s.id === sessionId);
  if (!target) {
    return jsonError("Session not found.", 404);
  }

  const deleted = await revokeUserSessionById(auth.user.id, sessionId);
  if (!deleted) {
    return jsonError("Session not found.", 404);
  }

  const response = NextResponse.json({
    message: "Device signed out.",
    revokedSessionId: sessionId,
    signedOutCurrentDevice: target.isCurrent,
  });
  if (target.isCurrent) {
    attachClearedSessionCookieToResponse(response, request);
  }
  return response;
}
