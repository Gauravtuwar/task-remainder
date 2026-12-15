import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isPostgresMode } from "@/lib/db/client";
import { isSmtpConfigured } from "@/lib/email";
import { isWebPushConfigured } from "@/lib/push";
import { isGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  let user = null;
  try {
    user = await getCurrentUser();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Session check failed";
    console.error(`[TASKER Auth Me Error] ${msg}`);
  }
  const postgres = isPostgresMode();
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
    },
  });
}
