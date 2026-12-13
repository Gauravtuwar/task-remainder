import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isHttpsRequest } from "@/lib/auth";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  buildGoogleCalendarAuthUrl,
  isGoogleCalendarConfigured,
} from "@/lib/google-calendar";
import { generateOpaqueToken, getAppOrigin } from "@/lib/security";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  const origin = getAppOrigin(request.url);
  if ("response" in auth) {
    return NextResponse.redirect(`${origin}/login`);
  }

  if (!isGoogleCalendarConfigured()) {
    return NextResponse.redirect(
      `${origin}/calendar?integrationError=${encodeURIComponent(
        "Google Calendar OAuth requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local.",
      )}`,
    );
  }

  const state = generateOpaqueToken(24);
  const cookieStore = await cookies();
  cookieStore.set("seasona_gcal_state", `${auth.user.id}:${state}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 600,
  });

  return NextResponse.redirect(buildGoogleCalendarAuthUrl(state, request.url));
}
