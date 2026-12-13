import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  disconnectCalendarIntegration,
  getCalendarIntegrations,
} from "@/lib/db/repository";
import { isGoogleCalendarConfigured } from "@/lib/google-calendar";
import { getAppOrigin } from "@/lib/security";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const integrations = await getCalendarIntegrations(auth.user.id);
  const apple = integrations.find((i) => i.provider === "apple_ics");
  const google = integrations.find((i) => i.provider === "google");
  const origin = getAppOrigin(request.url);

  return NextResponse.json({
    googleConfigured: isGoogleCalendarConfigured(),
    google: google || { provider: "google", status: "disconnected", lastSyncedAt: null, syncError: null },
    apple: {
      provider: "apple_ics",
      status: apple?.status || "disconnected",
      feedUrl: apple?.icsFeedToken ? `${origin}/api/calendar/feed/${apple.icsFeedToken}` : null,
    },
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const provider = url.searchParams.get("provider");
  if (provider !== "google" && provider !== "apple_ics") {
    return jsonError("Invalid calendar provider.", 400);
  }

  await disconnectCalendarIntegration(auth.user.id, provider);
  return NextResponse.json({ message: `${provider} calendar disconnected.` });
}
