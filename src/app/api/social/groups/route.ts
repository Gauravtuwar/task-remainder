import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  createFriendGroup,
  ensureReferralCode,
  joinFriendGroupByCode,
  listUserFriendGroups,
} from "@/lib/db/gamification-repo";
import { checkRateLimitPersistent } from "@/lib/rate-limit";
import { friendGroupCreateSchema, friendGroupJoinSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const referralCode = await ensureReferralCode(auth.user.id);
  const groups = await listUserFriendGroups(auth.user.id);
  return NextResponse.json({ referralCode, groups });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: { action?: string; name?: string; code?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  if (body.action === "join") {
    const rate = await checkRateLimitPersistent(`group-join:${auth.user.id}`, 15, 60_000);
    if (!rate.allowed) {
      return jsonError(`Too many group join attempts. Please wait ${rate.retryAfterSeconds}s.`, 429);
    }
    const parsed = friendGroupJoinSchema.safeParse({ code: body.code });
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message || "Invalid invite code.", 400);
    }
    const joined = await joinFriendGroupByCode(auth.user.id, parsed.data.code);
    if (!joined.group) {
      return jsonError(joined.error || "Unable to join friend group.", 404);
    }
    return NextResponse.json({
      group: joined.group,
      alreadyMember: joined.alreadyMember,
      message: joined.alreadyMember
        ? `You are already in ${joined.group.name}.`
        : `Joined ${joined.group.name}!`,
    });
  }

  const parsed = friendGroupCreateSchema.safeParse({ name: body.name });
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid group name.", 400);
  }

  const group = await createFriendGroup(auth.user.id, parsed.data.name);
  return NextResponse.json({ group, message: `Created group "${group.name}".` }, { status: 201 });
}
