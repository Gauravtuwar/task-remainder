import { NextResponse } from "next/server";
import { isHttpsRequest } from "@/lib/auth";
import { createOAuthStateRecord } from "@/lib/db/repository";
import {
  createSignedOAuthState,
  getCanonicalRequestOrigin,
  SessionSecretConfigError,
} from "@/lib/security";
import { getGoogleOAuthConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const GOOGLE_OAUTH_STATE_COOKIE = "seasona_google_oauth_state";
export const GOOGLE_OAUTH_FROM_COOKIE = "seasona_google_oauth_from";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = getCanonicalRequestOrigin(request);
  const fromPage: "login" | "signup" =
    url.searchParams.get("from") === "signup" ? "signup" : "login";
  const secureCookie = isHttpsRequest(request);
  const googleCfg = getGoogleOAuthConfig();

  if (googleCfg.configured) {
    let state: string;
    try {
      state = createSignedOAuthState(fromPage);
    } catch (err) {
      if (err instanceof SessionSecretConfigError) {
        console.error("[TASKER Security Error] Missing or weak SESSION_SECRET for Google OAuth.");
        return NextResponse.redirect(
          `${origin}/${fromPage}?error=${encodeURIComponent(
            "Authentication server configuration is incomplete. Contact the administrator.",
          )}`,
          302,
        );
      }
      throw err;
    }
    await createOAuthStateRecord({ state, fromPage, origin, ttlMinutes: 15 });

    const params = new URLSearchParams({
      client_id: googleCfg.clientId,
      redirect_uri: `${origin}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      prompt: "select_account",
      access_type: "online",
      state,
    });

    const response = NextResponse.redirect(
      `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      302,
    );
    response.cookies.set(GOOGLE_OAUTH_FROM_COOKIE, fromPage, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: 900,
    });
    response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: 900,
    });
    return response;
  }

  if (googleCfg.secretLooksMasked) {
    return NextResponse.redirect(
      `${origin}/${fromPage}?error=${encodeURIComponent(
        "GOOGLE_CLIENT_SECRET in .env.local appears to be masked (****). Copy the full unmasked Client Secret from Google Cloud Console and restart the server.",
      )}`,
      302,
    );
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${origin}/api/auth/google/callback`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (!error && data.url) {
        const response = NextResponse.redirect(data.url, 302);
        response.cookies.set(GOOGLE_OAUTH_FROM_COOKIE, fromPage, {
          httpOnly: true,
          sameSite: "lax",
          secure: secureCookie,
          path: "/",
          maxAge: 900,
        });
        return response;
      }
      const message =
        error?.message || "Unable to initiate Google sign-in via Supabase.";
      return NextResponse.redirect(
        `${origin}/${fromPage}?error=${encodeURIComponent(message)}`,
        302,
      );
    }
  }

  return NextResponse.redirect(
    `${origin}/${fromPage}?error=${encodeURIComponent(
      "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or Supabase Google Auth) in .env.local.",
    )}`,
    302,
  );
}
