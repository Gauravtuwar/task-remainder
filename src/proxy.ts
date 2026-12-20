import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_UTILITY_ROUTES,
  matchesRoutePrefix,
  PRIVATE_APP_ROUTES,
} from "./lib/seo";

const SESSION_COOKIE = "seasona_session";

function hasAnySessionCookie(request: NextRequest): boolean {
  if (request.cookies.get(SESSION_COOKIE)?.value) return true;
  for (const c of request.cookies.getAll()) {
    if (c.name.startsWith("sb-") && c.name.includes("auth-token") && c.value) {
      return true;
    }
  }
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPrivate = matchesRoutePrefix(pathname, PRIVATE_APP_ROUTES);
  const isAuthUtility = matchesRoutePrefix(pathname, AUTH_UTILITY_ROUTES);
  const isApi = pathname.startsWith("/api/");

  if (isPrivate && !hasAnySessionCookie(request)) {
    const accept = request.headers.get("accept") || "";
    const isNextPrefetch =
      request.headers.has("next-router-prefetch") ||
      request.headers.get("purpose") === "prefetch";
    if (!isNextPrefetch && accept.includes("text/html")) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${search}`);
      const redirectRes = NextResponse.redirect(loginUrl, 307);
      redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      redirectRes.headers.set("Cache-Control", "private, no-store, max-age=0");
      return redirectRes;
    }
  }

  const response = NextResponse.next();

  if (isPrivate || isAuthUtility || isApi) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  if (isPrivate || isApi) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|logo.png|icons/|sounds/|screenshots/|manifest.json|sw.js|opengraph-image|robots.txt|sitemap.xml).*)",
  ],
};
