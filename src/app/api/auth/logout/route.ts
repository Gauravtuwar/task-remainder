import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clearSessionCookie, SESSION_COOKIE_NAME } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import { deleteSessionByToken } from "@/lib/db/repository";
import { verifySameOriginRequest } from "@/lib/security";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (rawToken) {
      await deleteSessionByToken(rawToken);
    }
    await clearSessionCookie(request);

    if (isSupabaseConfigured()) {
      try {
        const supabase = await createSupabaseServerClient();
        await supabase?.auth.signOut();
      } catch {
        // ignore
      }
    }

    return NextResponse.json({ message: "Signed out securely." });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Logout error";
    console.error(`[TASKER Logout Error] ${msg}`);
    return jsonError("Unable to complete sign-out cleanly.", 500);
  }
}
