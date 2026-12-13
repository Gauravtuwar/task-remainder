import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { removePushSubscription, upsertPushSubscription } from "@/lib/db/repository";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return jsonError("Invalid Web Push subscription payload.", 400);
  }

  const sub = await upsertPushSubscription(auth.user.id, {
    endpoint: body.endpoint,
    p256dh: body.keys.p256dh,
    auth: body.keys.auth,
    userAgent: request.headers.get("user-agent") || "",
  });

  return NextResponse.json({ subscription: sub }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: { endpoint?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  if (!body.endpoint) return jsonError("Endpoint required.", 400);
  await removePushSubscription(body.endpoint, auth.user.id);
  return NextResponse.json({ message: "Push subscription removed." });
}
