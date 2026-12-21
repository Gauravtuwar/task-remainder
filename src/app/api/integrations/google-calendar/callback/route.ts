import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { upsertGoogleCalendarIntegration } from "@/lib/db/repository";
import {
  exchangeGoogleCalendarCode,
  isGoogleCalendarConfigured,
} from "@/lib/google-calendar";
import { getAppOrigin, verifySignedCalendarState } from "@/lib/security";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = getAppOrigin(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error || !code || !isGoogleCalendarConfigured()) {
    return NextResponse.redirect(
      `${origin}/calendar?integrationError=${encodeURIComponent(
        error ? "Google Calendar authorization was cancelled." : "Google Calendar callback failed.",
      )}`,
    );
  }

  const cookieStore = await cookies();
  const stored = cookieStore.get("seasona_gcal_state")?.value;
  cookieStore.delete("seasona_gcal_state");

  const userId = verifySignedCalendarState(stored, state);
  const currentUser = await getCurrentUser({ touchActivity: false });
  if (!userId || (currentUser && currentUser.id !== userId)) {
    return NextResponse.redirect(
      `${origin}/calendar?integrationError=${encodeURIComponent("Invalid OAuth state.")}`,
    );
  }

  try {
    const tokens = await exchangeGoogleCalendarCode(code, request.url);
    const expiresAt = tokens.expires_in
      ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
      : null;

    await upsertGoogleCalendarIntegration(userId, {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt,
      externalCalendarId: "primary",
    });

    return NextResponse.redirect(`${origin}/calendar?integrationSuccess=google`);
  } catch {
    return NextResponse.redirect(
      `${origin}/calendar?integrationError=${encodeURIComponent("Could not connect Google Calendar.")}`,
    );
  }
}
