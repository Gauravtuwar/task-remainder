import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { attachSessionCookieToResponse } from "@/lib/auth";
import {
  consumeOAuthStateRecord,
  createSessionRecord,
  findOrCreateGoogleUser,
  MaxActiveDevicesError,
} from "@/lib/db/repository";
import {
  getCanonicalRequestOrigin,
  SessionSecretConfigError,
  verifySignedOAuthState,
} from "@/lib/security";
import { getGoogleOAuthConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GOOGLE_OAUTH_FROM_COOKIE, GOOGLE_OAUTH_STATE_COOKIE } from "../route";

function mapOAuthErrorMessage(oauthError: string, origin: string): string {
  switch (oauthError) {
    case "access_denied":
      return "Google sign-in was cancelled. Select an account to continue when ready.";
    case "invalid_client":
    case "unauthorized_client":
      return "Invalid Google OAuth client configuration. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.";
    case "redirect_uri_mismatch":
      return `Google OAuth redirect URI mismatch. Register ${origin}/api/auth/google/callback in Google Cloud Console.`;
    default:
      return `Google authentication failed (${oauthError}). Please try again.`;
  }
}

function redirectWithCleanup(url: string, status = 302): NextResponse {
  const res = NextResponse.redirect(url, status);
  res.cookies.delete(GOOGLE_OAUTH_FROM_COOKIE);
  res.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);
  return res;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = getCanonicalRequestOrigin(request);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");
  const oauthErrorDescription = url.searchParams.get("error_description");

  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(GOOGLE_OAUTH_FROM_COOKIE)?.value;
  const cookieState = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  let parsedSignedState: ReturnType<typeof verifySignedOAuthState> | null = null;
  if (state) {
    try {
      parsedSignedState = verifySignedOAuthState(state);
    } catch (err) {
      if (err instanceof SessionSecretConfigError) {
        console.error("[TASKER Security Error] Missing or weak SESSION_SECRET on Google OAuth callback.");
        return redirectWithCleanup(
          `${origin}/${fromCookie === "signup" ? "signup" : "login"}?error=${encodeURIComponent(
            "Authentication server configuration is incomplete. Contact the administrator.",
          )}`,
        );
      }
      throw err;
    }
  }

  let authPage: "login" | "signup" =
    fromCookie === "signup" || parsedSignedState?.fromPage === "signup"
      ? "signup"
      : "login";

  if (oauthError) {
    const msg =
      oauthError === "access_denied"
        ? mapOAuthErrorMessage(oauthError, origin)
        : oauthErrorDescription || mapOAuthErrorMessage(oauthError, origin);
    return redirectWithCleanup(
      `${origin}/${authPage}?error=${encodeURIComponent(msg)}`,
    );
  }

  if (!code) {
    return redirectWithCleanup(
      `${origin}/${authPage}?error=${encodeURIComponent("Missing authorization code from Google.")}`,
    );
  }

  const googleCfg = getGoogleOAuthConfig();

  if (googleCfg.configured) {
    // Validate OAuth state using both HMAC signature + single-use SQLite state store
    // (cookie is verified if present, while remaining resilient to webview/cross-window cookie partitioning)
    if (!state || !parsedSignedState?.valid) {
      return redirectWithCleanup(
        `${origin}/${authPage}?error=${encodeURIComponent(
          "Your sign-in session expired or did not match. Please click Continue with Google again.",
        )}`,
      );
    }

    const consumed = await consumeOAuthStateRecord(state);
    if (!consumed) {
      // Fallback: if DB record wasn't found (e.g. cold serverless instance), accept only if browser cookie also matches HMAC-verified state
      if (!cookieState || cookieState !== state) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent(
            "Your sign-in session expired or was already used. Please click Continue with Google again.",
          )}`,
        );
      }
    } else {
      authPage = consumed.fromPage;
    }

    const callbackOrigin = consumed?.origin || origin;

    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: googleCfg.clientId,
          client_secret: googleCfg.clientSecret,
          redirect_uri: `${callbackOrigin}/api/auth/google/callback`,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        const errBody = (await tokenRes.json().catch(() => ({}))) as {
          error?: string;
          error_description?: string;
        };
        if (errBody.error === "invalid_client" || errBody.error === "redirect_uri_mismatch") {
          return redirectWithCleanup(
            `${origin}/${authPage}?error=${encodeURIComponent(mapOAuthErrorMessage(errBody.error, callbackOrigin))}`,
          );
        }
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent(
            errBody.error_description || "Google authentication token exchange failed. Please try again.",
          )}`,
        );
      }

      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent("Google did not return a valid access token.")}`,
        );
      }

      const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!profileRes.ok) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent("Could not retrieve your Google profile. Please try again.")}`,
        );
      }

      const profileJson = (await profileRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };

      if (!profileJson.sub || !profileJson.email) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent("Google account did not provide a valid email address.")}`,
        );
      }

      if (profileJson.email_verified === false) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent("Please verify your email address with Google before signing in.")}`,
        );
      }

      const user = await findOrCreateGoogleUser({
        email: profileJson.email,
        fullName: profileJson.name || profileJson.email.split("@")[0] || "TASKER User",
        googleId: profileJson.sub,
        avatarUrl: profileJson.picture || null,
        emailVerified: true,
      });

      const session = await createSessionRecord(
        user.id,
        true,
        request.headers.get("user-agent") || "",
      );
      const response = redirectWithCleanup(`${origin}/dashboard?auth=google`, 302);
      attachSessionCookieToResponse(response, session.rawToken, session.expiresAt, request);
      return response;
    } catch (err) {
      if (err instanceof MaxActiveDevicesError) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent(err.message)}`,
        );
      }
      return redirectWithCleanup(
        `${origin}/${authPage}?error=${encodeURIComponent(
          "Network error while connecting to Google authentication. Please check your connection and try again.",
        )}`,
      );
    }
  }

  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          return redirectWithCleanup(
            `${origin}/${authPage}?error=${encodeURIComponent(error.message || "Supabase Google authentication failed.")}`,
          );
        }
        const {
          data: { user: sbUser },
        } = await supabase.auth.getUser();
        if (!sbUser?.email) {
          return redirectWithCleanup(
            `${origin}/${authPage}?error=${encodeURIComponent("Supabase did not return a verified Google email.")}`,
          );
        }
        if (!sbUser.email_confirmed_at) {
          return redirectWithCleanup(
            `${origin}/${authPage}?error=${encodeURIComponent("Please verify your email address with Google before signing in.")}`,
          );
        }

        const localUser = await findOrCreateGoogleUser({
          email: sbUser.email,
          fullName:
            (sbUser.user_metadata?.full_name as string | undefined) ||
            (sbUser.user_metadata?.name as string | undefined) ||
            sbUser.email.split("@")[0] ||
            "TASKER User",
          googleId: sbUser.id,
          avatarUrl:
            (sbUser.user_metadata?.avatar_url as string | undefined) ||
            (sbUser.user_metadata?.picture as string | undefined) ||
            null,
          emailVerified: true,
        });
        try {
          const session = await createSessionRecord(
            localUser.id,
            true,
            request.headers.get("user-agent") || "",
          );
          const response = redirectWithCleanup(`${origin}/dashboard?auth=google`, 302);
          attachSessionCookieToResponse(response, session.rawToken, session.expiresAt, request);
          return response;
        } catch (err) {
          if (err instanceof MaxActiveDevicesError) {
            await supabase.auth.signOut().catch(() => undefined);
            return redirectWithCleanup(
              `${origin}/${authPage}?error=${encodeURIComponent(err.message)}`,
            );
          }
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof MaxActiveDevicesError) {
        return redirectWithCleanup(
          `${origin}/${authPage}?error=${encodeURIComponent(err.message)}`,
        );
      }
      return redirectWithCleanup(
        `${origin}/${authPage}?error=${encodeURIComponent(
          "Network failure while completing Supabase Google sign-in.",
        )}`,
      );
    }
  }

  return redirectWithCleanup(
    `${origin}/${authPage}?error=${encodeURIComponent(
      "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or Supabase Google Auth) in .env.local.",
    )}`,
  );
}
