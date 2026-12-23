import { cache } from "react";
import { cookies } from "next/headers";
import type { AuthenticatedSessionUser } from "@/types/seasona";
import {
  createUserAccount,
  findOrCreateGoogleUser,
  findUserByEmail,
  findUserById,
  getAuthenticatedUserById,
  inspectSessionByToken,
  type SessionExpiryReason,
} from "./db/repository";
import { isSupabaseConfigured } from "./supabase/config";
import { createSupabaseServerClient } from "./supabase/server";

export const SESSION_COOKIE_NAME = "seasona_session";

export function isHttpsRequest(request?: Request): boolean {
  if (request) {
    const proto = request.headers.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim() === "https";
    const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").toLowerCase();
    if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) return false;
    if (request.url.startsWith("https://")) return true;
    if (request.url.startsWith("http://")) return false;
  }
  return Boolean(process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://"));
}

export function attachSessionCookieToResponse(
  response: { cookies: { set: (name: string, value: string, options: Record<string, unknown>) => void } },
  rawToken: string,
  expiresAt: string,
  request?: Request,
): void {
  response.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function setSessionCookie(
  rawToken: string,
  expiresAt: string,
  request?: Request,
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    expires: new Date(expiresAt),
  });
}

export function attachClearedSessionCookieToResponse(
  response: { cookies: { set: (name: string, value: string, options: Record<string, unknown>) => void } },
  request?: Request,
): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 0,
  });
}

export async function clearSessionCookie(request?: Request): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 0,
  });
}

export interface CurrentUserStatus {
  user: AuthenticatedSessionUser | null;
  expired: boolean;
  expiredReason: SessionExpiryReason | null;
  hadCookie: boolean;
  sessionId?: string;
}

const inspectPassiveSessionCached = cache(async (token: string) => {
  return inspectSessionByToken(token, { touchActivity: false });
});

export async function getCurrentUserWithStatus(
  options?: { touchActivity?: boolean },
): Promise<CurrentUserStatus> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const inspected =
      options?.touchActivity === false
        ? await inspectPassiveSessionCached(token)
        : await inspectSessionByToken(token, options);
    return {
      user: inspected.user,
      expired: inspected.expired,
      expiredReason: inspected.expiredReason,
      hadCookie: true,
      sessionId: inspected.sessionId,
    };
  }

  // Fallback check for Supabase Auth session when no TASKER session cookie is present
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const {
          data: { user: sbUser },
        } = await supabase.auth.getUser();
        if (sbUser?.email) {
          const isGoogle = sbUser.app_metadata?.provider === "google";
          let localUser =
            (await findUserById(sbUser.id)) || (await findUserByEmail(sbUser.email));
          if (!localUser) {
            if (isGoogle) {
              localUser = await findOrCreateGoogleUser({
                email: sbUser.email,
                fullName:
                  (sbUser.user_metadata?.full_name as string | undefined) ||
                  sbUser.email.split("@")[0] ||
                  "TASKER User",
                googleId: sbUser.id,
                avatarUrl: (sbUser.user_metadata?.avatar_url as string | undefined) || null,
                emailVerified: true,
              });
            } else {
              localUser = await createUserAccount({
                id: sbUser.id,
                email: sbUser.email,
                fullName:
                  (sbUser.user_metadata?.full_name as string | undefined) ||
                  sbUser.email.split("@")[0] ||
                  "TASKER User",
                passwordHash: null,
                authProvider: "email",
                providerAccountId: sbUser.id,
                emailVerified: Boolean(sbUser.email_confirmed_at),
              });
            }
          }
          return {
            user: await getAuthenticatedUserById(localUser.id),
            expired: false,
            expiredReason: null,
            hadCookie: false,
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return { user: null, expired: false, expiredReason: null, hadCookie: false };
}

export async function getCurrentUser(
  options?: { touchActivity?: boolean },
): Promise<AuthenticatedSessionUser | null> {
  const result = await getCurrentUserWithStatus(options);
  return result.user;
}
