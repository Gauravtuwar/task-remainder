import { cookies } from "next/headers";
import type { AuthenticatedSessionUser } from "@/types/seasona";
import {
  createUserAccount,
  findOrCreateGoogleUser,
  findUserByEmail,
  findUserById,
  getAuthenticatedUserById,
  getSessionUserByToken,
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

export async function getCurrentUser(): Promise<AuthenticatedSessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const user = await getSessionUserByToken(token);
    if (user) return user;
  }

  // Fallback check for Supabase Auth session when Supabase is configured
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
          return getAuthenticatedUserById(localUser.id);
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}
