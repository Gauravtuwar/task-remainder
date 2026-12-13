import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isSmtpConfigured } from "@/lib/email";
import { isWebPushConfigured } from "@/lib/push";
import { isGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json({
    user,
    capabilities: {
      googleOAuthConfigured: isGoogleOAuthConfigured() || isSupabaseConfigured(),
      supabaseConfigured: isSupabaseConfigured(),
      webPushConfigured: isWebPushConfigured(),
      vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null,
      smtpConfigured: isSmtpConfigured(),
    },
  });
}
