import { NextResponse } from "next/server";
import {
  attachClearedSessionCookieToResponse,
  getCurrentUserWithStatus,
} from "@/lib/auth";
import { getServerCapabilities } from "@/lib/capabilities";
import { dbGet, isPostgresMode } from "@/lib/db/client";
import { getPostgresDiagnosticMetadata } from "@/lib/db/postgres";

export async function GET(request: Request) {
  let user = null;
  let sessionExpired = false;
  let expiredReason: string | null = null;
  let shouldClearCookie = false;

  try {
    const status = await getCurrentUserWithStatus({ touchActivity: false });
    user = status.user;
    sessionExpired = status.expired;
    expiredReason = status.expiredReason;
    shouldClearCookie = status.hadCookie && !status.user;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Session check failed";
    console.error(`[TASKER Auth Me Error] ${msg}`);
  }
  const postgres = isPostgresMode();
  const checkDb = new URL(request.url).searchParams.get("checkDb") === "1";
  let databaseConnected: boolean | undefined;
  let pgErrorCode: string | null | undefined;
  let pgErrorMessage: string | null | undefined;
  if (checkDb) {
    try {
      const ping = await dbGet<{ ok: number }>("SELECT 1 AS ok");
      databaseConnected = Number(ping?.ok) === 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Database ping failed";
      const code =
        err && typeof err === "object" && "code" in err && typeof err.code === "string"
          ? err.code
          : null;
      console.error(`[TASKER DB Health Error] (${code || "unknown"}) ${msg}`);
      databaseConnected = false;
      pgErrorCode = code;
      pgErrorMessage = msg;
    }
  }
  const response = NextResponse.json({
    user,
    sessionExpired,
    expiredReason,
    capabilities: {
      ...getServerCapabilities(),
      ...(checkDb
        ? {
            databaseConnected,
            ...(postgres
              ? {
                  databaseDiagnostics: {
                    ...getPostgresDiagnosticMetadata(),
                    pgErrorCode: user ? (pgErrorCode ?? null) : null,
                    pgErrorMessage: user ? (pgErrorMessage ?? null) : null,
                  },
                }
              : {}),
          }
        : {}),
    },
  });
  if (shouldClearCookie) {
    attachClearedSessionCookieToResponse(response, request);
  }
  return response;
}
