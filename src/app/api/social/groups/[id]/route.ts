import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  getGroupLeaderboard,
  updateGroupMembership,
} from "@/lib/db/gamification-repo";
import { friendGroupMembershipPatchSchema } from "@/lib/validation";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const url = new URL(request.url);
  const periodParam = url.searchParams.get("period");
  const period =
    periodParam === "daily" || periodParam === "monthly" ? periodParam : "weekly";

  const res = await getGroupLeaderboard(
    auth.user.id,
    id,
    period,
    auth.user.profile.timezone || "UTC",
  );
  if (res.error) return jsonError(res.error, 403);
  return NextResponse.json({ period, entries: res.entries });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = friendGroupMembershipPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid group update.", 400);
  }

  const ok = await updateGroupMembership(auth.user.id, id, parsed.data);
  if (!ok) return jsonError("Group membership not found.", 404);
  return NextResponse.json({ ok: true });
}
