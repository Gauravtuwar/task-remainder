import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { dbGet, isPostgresMode } from "@/lib/db/client";
import { getPostgresDiagnosticMetadata } from "@/lib/db/postgres";
import { isSmtpConfigured } from "@/lib/email";
import { isWebPushConfigured } from "@/lib/push";
import { isGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET(request: Request) {
  let user = null;
  try {
    user = await getCurrentUser();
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
  return NextResponse.json({
    user,
    capabilities: {
      googleOAuthConfigured: isGoogleOAuthConfigured() || isSupabaseConfigured(),
      supabaseConfigured: isSupabaseConfigured(),
      webPushConfigured: isWebPushConfigured(),
      vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null,
      smtpConfigured: isSmtpConfigured(),
      databaseMode: postgres ? "postgresql" : process.env.VERCEL ? "ephemeral_sqlite" : "sqlite",
      persistentDatabase: postgres || !process.env.VERCEL,
      ...(checkDb
        ? {
            databaseConnected,
            ...(postgres
              ? {
                  databaseDiagnostics: {
                    ...getPostgresDiagnosticMetadata(),
                    pgErrorCode: pgErrorCode ?? null,
                    pgErrorMessage: pgErrorMessage ?? null,
                  },
                }
              : {}),
          }
        : {}),
    },
  });
}
