import crypto from "node:crypto";
import type {
  DigitalActivitySessionRecord,
  DigitalActivityType,
  FriendGroupRecord,
  FriendLeaderboardEntry,
  GemTransactionRecord,
  HabitCategory,
  HabitRecord,
  NotificationRecord,
  TaskDifficulty,
  TaskRecord,
  UserGemsRecord,
  WeeklyProductivityReport,
} from "@/types/seasona";
import {
  dbAll,
  dbBool,
  dbGet,
  dbRun,
  isPostgresMode,
  withDbTransaction,
  type DbExecutor,
} from "./client";
import {
  addDaysToDateString,
  getCurrentTimeString,
  getTodayDateString,
  isValidTimeZone,
  zonedWallClockToUtc,
} from "../dates";
import { sendTransactionalEmail } from "../email";
import { generateOpaqueToken, sanitizeText } from "../security";

export const GEM_REWARD_MAP: Record<TaskDifficulty, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
};

export const STREAK_FREEZE_GEM_COST = 10;
export const MAX_DAILY_STANDALONE_ACTIVITY_GEMS = 3;
export const STANDALONE_ACTIVITY_REWARD_COOLDOWN_MS = 60_000;
export const MIN_STANDALONE_ACTIVITY_TRACKED_SECONDS = 60;

function nowIso(): string {
  return new Date().toISOString();
}

export function getGemsForDifficulty(difficulty: TaskDifficulty | string | undefined): number {
  if (difficulty === "hard") return GEM_REWARD_MAP.hard;
  if (difficulty === "medium") return GEM_REWARD_MAP.medium;
  return GEM_REWARD_MAP.easy;
}

async function ensureUserGemsRowWith(db: DbExecutor, userId: string): Promise<void> {
  await db.run(
    `INSERT INTO user_gems (id, user_id, balance, total_earned, total_spent, updated_at)
     VALUES (?, ?, 0, 0, 0, ?)
     ON CONFLICT(user_id) DO NOTHING`,
    crypto.randomUUID(),
    userId,
    nowIso(),
  );
}

export async function ensureUserGemsRow(userId: string): Promise<void> {
  await ensureUserGemsRowWith(
    { get: dbGet, all: dbAll, run: dbRun },
    userId,
  );
}

export async function getUserGems(userId: string): Promise<UserGemsRecord> {
  await ensureUserGemsRow(userId);
  const row = (await dbGet<Record<string, unknown>>(
    "SELECT * FROM user_gems WHERE user_id = ?",
    userId,
  ))!;
  return {
    userId: String(row.user_id),
    balance: Number(row.balance ?? 0),
    totalEarned: Number(row.total_earned ?? 0),
    totalSpent: Number(row.total_spent ?? 0),
    updatedAt: String(row.updated_at),
  };
}

export async function listGemTransactions(
  userId: string,
  limit = 40,
): Promise<GemTransactionRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM gem_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    userId,
    limit,
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    delta: Number(r.delta),
    txType: r.tx_type as GemTransactionRecord["txType"],
    sourceId: r.source_id ? String(r.source_id) : null,
    description: String(r.description ?? ""),
    createdAt: String(r.created_at),
  }));
}

export async function awardGemsIdempotentInTx(
  tx: DbExecutor,
  userId: string,
  params: {
    delta: number;
    txType: GemTransactionRecord["txType"];
    sourceId: string | null;
    dedupeKey: string;
    description: string;
  },
): Promise<{ awarded: boolean; balance: number }> {
  await ensureUserGemsRowWith(tx, userId);

  if (params.delta === 0) {
    const row = await tx.get<{ balance: number }>(
      "SELECT balance FROM user_gems WHERE user_id = ?",
      userId,
    );
    return { awarded: false, balance: Number(row?.balance ?? 0) };
  }

  const ts = nowIso();
  const dedupeKey = sanitizeText(params.dedupeKey, 200);
  const description = sanitizeText(params.description, 240);

  if (params.delta > 0) {
    const insertRes = await tx.run(
      `INSERT INTO gem_transactions (id, user_id, delta, tx_type, source_id, dedupe_key, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(dedupe_key) DO NOTHING`,
      crypto.randomUUID(),
      userId,
      params.delta,
      params.txType,
      params.sourceId,
      dedupeKey,
      description,
      ts,
    );

    if (insertRes.changes !== 1) {
      const row = await tx.get<{ balance: number }>(
        "SELECT balance FROM user_gems WHERE user_id = ?",
        userId,
      );
      return { awarded: false, balance: Number(row?.balance ?? 0) };
    }

    await tx.run(
      `UPDATE user_gems SET balance = balance + ?, total_earned = total_earned + ?, updated_at = ?
       WHERE user_id = ?`,
      params.delta,
      params.delta,
      ts,
      userId,
    );

    const row = await tx.get<{ balance: number }>(
      "SELECT balance FROM user_gems WHERE user_id = ?",
      userId,
    );
    return { awarded: true, balance: Number(row?.balance ?? 0) };
  }

  const abs = Math.abs(params.delta);
  const debitRes = await tx.run(
    `UPDATE user_gems
     SET balance = balance - ?, total_spent = total_spent + ?, updated_at = ?
     WHERE user_id = ? AND balance >= ?`,
    abs,
    abs,
    ts,
    userId,
    abs,
  );
  if (debitRes.changes !== 1) {
    const row = await tx.get<{ balance: number }>(
      "SELECT balance FROM user_gems WHERE user_id = ?",
      userId,
    );
    return { awarded: false, balance: Number(row?.balance ?? 0) };
  }

  const txRes = await tx.run(
    `INSERT INTO gem_transactions (id, user_id, delta, tx_type, source_id, dedupe_key, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
    crypto.randomUUID(),
    userId,
    params.delta,
    params.txType,
    params.sourceId,
    dedupeKey,
    description,
    ts,
  );
  if (txRes.changes !== 1) {
    throw new Error("Duplicate debit transaction conflict.");
  }

  const row = await tx.get<{ balance: number }>(
    "SELECT balance FROM user_gems WHERE user_id = ?",
    userId,
  );
  return { awarded: true, balance: Number(row?.balance ?? 0) };
}

export async function awardGemsIdempotent(
  userId: string,
  params: {
    delta: number;
    txType: GemTransactionRecord["txType"];
    sourceId: string | null;
    dedupeKey: string;
    description: string;
  },
): Promise<{ awarded: boolean; balance: number }> {
  return withDbTransaction((tx) => awardGemsIdempotentInTx(tx, userId, params));
}

export function evaluateTaskCompletionVerification(
  task: TaskRecord,
  input?: {
    confirmCompletion?: boolean;
    verificationNote?: string;
    attachmentUrl?: string | null;
  },
): {
  eligible: boolean;
  methodUsed: string;
  reason: string;
  error?: string;
} {
  const method = task.verificationMethod || "manual";
  const hasAttachment = Boolean(input?.attachmentUrl ?? task.attachmentUrl);
  const noteText = (
    input?.verificationNote ??
    task.verificationNote ??
    task.notes ??
    ""
  ).trim();
  const targetSecs = Math.max(60, (task.targetDurationMinutes || 15) * 60);

  if (method === "attachment") {
    if (hasAttachment) {
      return {
        eligible: true,
        methodUsed: "attachment",
        reason: "Auto-verified via uploaded attachment.",
      };
    }
    if (input?.confirmCompletion) {
      return {
        eligible: true,
        methodUsed: "manual",
        reason: "Manually confirmed completion.",
      };
    }
    return {
      eligible: false,
      methodUsed: "attachment",
      reason: "",
      error: "Attach a proof file to auto-verify this task, or explicitly confirm completion.",
    };
  }

  if (method === "activity_timer") {
    if (task.trackedSeconds >= targetSecs) {
      return {
        eligible: true,
        methodUsed: "activity_timer",
        reason: `Auto-verified via ${Math.floor(task.trackedSeconds / 60)}m activity timer.`,
      };
    }
    if (input?.confirmCompletion) {
      return {
        eligible: true,
        methodUsed: "manual",
        reason: "Confirmed digital activity completion.",
      };
    }
    return {
      eligible: false,
      methodUsed: "activity_timer",
      reason: "",
      error: `Complete at least ${Math.ceil(targetSecs / 60)} minute(s) on the activity timer or confirm completion.`,
    };
  }

  if (method === "note") {
    if (noteText.length >= 5) {
      return {
        eligible: true,
        methodUsed: "note",
        reason: "Auto-verified via completion reflection note.",
      };
    }
    if (input?.confirmCompletion) {
      return {
        eligible: true,
        methodUsed: "manual",
        reason: "Manually confirmed completion.",
      };
    }
    return {
      eligible: false,
      methodUsed: "note",
      reason: "",
      error: "Add a short verification note (5+ chars) or confirm manual completion.",
    };
  }

  return {
    eligible: true,
    methodUsed: "manual",
    reason: "Manual completion confirmed.",
  };
}

export async function purchaseStreakFreezeWithGems(userId: string): Promise<{
  ok: boolean;
  error?: string;
  gems: UserGemsRecord;
  streakFreezesOwned: number;
}> {
  return withDbTransaction(async (tx) => {
    await ensureUserGemsRowWith(tx, userId);

    const purchaseId = crypto.randomUUID();
    const debit = await awardGemsIdempotentInTx(tx, userId, {
      delta: -STREAK_FREEZE_GEM_COST,
      txType: "streak_freeze_purchase",
      sourceId: purchaseId,
      dedupeKey: `streak_freeze_purchase:${purchaseId}`,
      description: `Purchased 1 Streak Freeze (-${STREAK_FREEZE_GEM_COST} Gems)`,
    });

    if (!debit.awarded) {
      const gemsRow = (await tx.get<Record<string, unknown>>(
        "SELECT * FROM user_gems WHERE user_id = ?",
        userId,
      ))!;
      const streakRow = await tx.get<{ streak_freezes_owned?: number }>(
        "SELECT streak_freezes_owned FROM user_streaks WHERE user_id = ?",
        userId,
      );
      const balance = Number(gemsRow.balance ?? 0);
      return {
        ok: false,
        error: `You need ${STREAK_FREEZE_GEM_COST} Gems to buy a Streak Freeze (current balance: ${balance}).`,
        gems: {
          userId: String(gemsRow.user_id),
          balance,
          totalEarned: Number(gemsRow.total_earned ?? 0),
          totalSpent: Number(gemsRow.total_spent ?? 0),
          updatedAt: String(gemsRow.updated_at),
        },
        streakFreezesOwned: Number(streakRow?.streak_freezes_owned ?? 0),
      };
    }

    const ts = nowIso();
    await tx.run(
      `INSERT INTO user_streaks (id, user_id, current_streak, longest_streak, is_frozen, recovered_dates_json, protected_dates_json, streak_freezes_owned, total_fines_paid_inr, unfreeze_count, updated_at)
       VALUES (?, ?, 0, 0, FALSE, '[]', '[]', 1, 0, 0, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         streak_freezes_owned = user_streaks.streak_freezes_owned + 1,
         updated_at = excluded.updated_at`,
      crypto.randomUUID(),
      userId,
      ts,
    );

    const gemsRow = (await tx.get<Record<string, unknown>>(
      "SELECT * FROM user_gems WHERE user_id = ?",
      userId,
    ))!;
    const streakRow = (await tx.get<{ streak_freezes_owned: number }>(
      "SELECT streak_freezes_owned FROM user_streaks WHERE user_id = ?",
      userId,
    ))!;

    return {
      ok: true,
      gems: {
        userId: String(gemsRow.user_id),
        balance: Number(gemsRow.balance ?? 0),
        totalEarned: Number(gemsRow.total_earned ?? 0),
        totalSpent: Number(gemsRow.total_spent ?? 0),
        updatedAt: String(gemsRow.updated_at),
      },
      streakFreezesOwned: Number(streakRow.streak_freezes_owned ?? 0),
    };
  });
}

export async function spendGemsForStreakUnfreeze(
  userId: string,
  frozenDate: string | null,
): Promise<{ ok: boolean; balance: number; error?: string }> {
  return withDbTransaction(async (tx) => {
    const spendId = crypto.randomUUID();
    const res = await awardGemsIdempotentInTx(tx, userId, {
      delta: -STREAK_FREEZE_GEM_COST,
      txType: "streak_freeze_purchase",
      sourceId: spendId,
      dedupeKey: `streak_unfreeze_gems:${userId}:${frozenDate || spendId}:${spendId}`,
      description: `Unfroze streak${frozenDate ? ` (${frozenDate})` : ""} using ${STREAK_FREEZE_GEM_COST} Gems`,
    });
    if (!res.awarded) {
      return {
        ok: false,
        balance: res.balance,
        error: `You need ${STREAK_FREEZE_GEM_COST} Gems to unfreeze your streak (current balance: ${res.balance}).`,
      };
    }
    return { ok: true, balance: res.balance };
  });
}

function mapActivitySession(row: Record<string, unknown>): DigitalActivitySessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    taskId: row.task_id ? String(row.task_id) : null,
    activityType: row.activity_type as DigitalActivityType,
    title: String(row.title),
    sourceAppLabel: String(row.source_app_label ?? ""),
    targetMinutes: Number(row.target_minutes ?? 15),
    elapsedSeconds: Number(row.elapsed_seconds ?? 0),
    activeHeartbeatAt: row.active_heartbeat_at ? String(row.active_heartbeat_at) : null,
    status: row.status as DigitalActivitySessionRecord["status"],
    verificationMode: row.verification_mode as DigitalActivitySessionRecord["verificationMode"],
    gemsAwarded: Number(row.gems_awarded ?? 0),
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listActivitySessions(
  userId: string,
  limit = 40,
): Promise<DigitalActivitySessionRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM digital_activity_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?",
    userId,
    limit,
  );
  return rows.map(mapActivitySession);
}

export async function createActivitySession(
  userId: string,
  input: {
    taskId?: string | null;
    activityType: DigitalActivityType;
    title: string;
    sourceAppLabel?: string;
    targetMinutes?: number;
    verificationMode?: "timer" | "confirmation";
  },
): Promise<DigitalActivitySessionRecord> {
  const ts = nowIso();
  const id = crypto.randomUUID();
  const mode = input.verificationMode || "timer";
  const linkedTaskId = input.taskId
    ? ((
        await dbGet<{ id: string }>(
          "SELECT id FROM tasks WHERE id = ? AND user_id = ?",
          input.taskId,
          userId,
        )
      )?.id ?? null)
    : null;

  await dbRun(
    `INSERT INTO digital_activity_sessions (
      id, user_id, task_id, activity_type, title, source_app_label, target_minutes,
      elapsed_seconds, active_heartbeat_at, status, verification_mode, gems_awarded,
      started_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?)`,
    id,
    userId,
    linkedTaskId,
    input.activityType,
    sanitizeText(input.title, 180),
    sanitizeText(input.sourceAppLabel || "", 120),
    input.targetMinutes ?? 15,
    mode === "timer" ? ts : null,
    mode === "timer" ? "running" : "paused",
    mode,
    ts,
    ts,
    ts,
  );

  return mapActivitySession(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM digital_activity_sessions WHERE id = ? AND user_id = ?",
      id,
      userId,
    ))!,
  );
}

export async function updateActivitySession(
  userId: string,
  sessionId: string,
  action: "heartbeat" | "pause" | "resume" | "complete",
  options?: {
    elapsedDeltaSeconds?: number;
    windowFocused?: boolean;
    confirmCompletion?: boolean;
  },
): Promise<{ session: DigitalActivitySessionRecord | null; gemsAwarded: number; error?: string }> {
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM digital_activity_sessions WHERE id = ? AND user_id = ?",
    sessionId,
    userId,
  );
  if (!row) return { session: null, gemsAwarded: 0, error: "Activity session not found." };

  const current = mapActivitySession(row);
  if (current.status === "completed") {
    return { session: current, gemsAwarded: 0 };
  }

  const ts = nowIso();
  const nowMs = Date.now();

  if (action === "pause") {
    await dbRun(
      "UPDATE digital_activity_sessions SET status = 'paused', active_heartbeat_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?",
      ts,
      sessionId,
      userId,
    );
    return {
      session: mapActivitySession(
        (await dbGet<Record<string, unknown>>(
          "SELECT * FROM digital_activity_sessions WHERE id = ?",
          sessionId,
        ))!,
      ),
      gemsAwarded: 0,
    };
  }

  if (action === "resume") {
    await dbRun(
      "UPDATE digital_activity_sessions SET status = 'running', active_heartbeat_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      ts,
      ts,
      sessionId,
      userId,
    );
    return {
      session: mapActivitySession(
        (await dbGet<Record<string, unknown>>(
          "SELECT * FROM digital_activity_sessions WHERE id = ?",
          sessionId,
        ))!,
      ),
      gemsAwarded: 0,
    };
  }

  if (action === "heartbeat") {
    if (current.status !== "running" || options?.windowFocused === false) {
      return { session: current, gemsAwarded: 0 };
    }
    const lastMs = current.activeHeartbeatAt
      ? new Date(current.activeHeartbeatAt).getTime()
      : nowMs - 15_000;
    const realElapsedCap = Math.min(90, Math.max(1, Math.floor((nowMs - lastMs) / 1000) + 5));
    const safeDelta = Math.min(options?.elapsedDeltaSeconds ?? 0, realElapsedCap);
    const nextSeconds = current.elapsedSeconds + Math.max(0, safeDelta);

    await dbRun(
      `UPDATE digital_activity_sessions
       SET elapsed_seconds = ?, active_heartbeat_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      nextSeconds,
      ts,
      ts,
      sessionId,
      userId,
    );

    if (current.taskId && safeDelta > 0) {
      await dbRun(
        "UPDATE tasks SET tracked_seconds = tracked_seconds + ?, updated_at = ? WHERE id = ? AND user_id = ?",
        safeDelta,
        ts,
        current.taskId,
        userId,
      );
    }

    return {
      session: mapActivitySession(
        (await dbGet<Record<string, unknown>>(
          "SELECT * FROM digital_activity_sessions WHERE id = ?",
          sessionId,
        ))!,
      ),
      gemsAwarded: 0,
    };
  }

  // action === "complete"
  const requiredSeconds = Math.max(60, current.targetMinutes * 60);
  const timerMet = current.elapsedSeconds >= requiredSeconds;
  const confirmed = Boolean(options?.confirmCompletion);

  if (!timerMet && !confirmed) {
    return {
      session: current,
      gemsAwarded: 0,
      error: `Timer is at ${Math.floor(current.elapsedSeconds / 60)}m of ${current.targetMinutes}m. Finish the timer or confirm activity completion manually.`,
    };
  }

  // Prevent rewarding idle unconfirmed open windows
  if (current.verificationMode === "timer" && !timerMet && !confirmed) {
    return {
      session: current,
      gemsAwarded: 0,
      error: "Timer goal not met yet.",
    };
  }

  return withDbTransaction(async (tx) => {
    const claimRes = await tx.run(
      `UPDATE digital_activity_sessions
       SET status = 'completed', completed_at = COALESCE(completed_at, ?), updated_at = ?
       WHERE id = ? AND user_id = ? AND status != 'completed'`,
      ts,
      ts,
      sessionId,
      userId,
    );

    if (claimRes.changes !== 1) {
      const latest = await tx.get<Record<string, unknown>>(
        "SELECT * FROM digital_activity_sessions WHERE id = ? AND user_id = ?",
        sessionId,
        userId,
      );
      return {
        session: latest ? mapActivitySession(latest) : current,
        gemsAwarded: 0,
      };
    }

    let rewardGems = 0;
    if (current.taskId) {
      const taskRow = await tx.get<Record<string, unknown>>(
        "SELECT * FROM tasks WHERE id = ? AND user_id = ?",
        current.taskId,
        userId,
      );
      if (taskRow) {
        const difficulty = (taskRow.difficulty as TaskDifficulty) || "easy";
        const targetReward = getGemsForDifficulty(difficulty);
        const awardRes = await awardGemsIdempotentInTx(tx, userId, {
          delta: targetReward,
          txType: "task_reward",
          sourceId: current.taskId,
          dedupeKey: `task_reward:${current.taskId}`,
          description: `Verified digital activity for "${String(taskRow.title)}" (+${targetReward} Gem${targetReward === 1 ? "" : "s"})`,
        });
        rewardGems = awardRes.awarded ? targetReward : 0;
        await tx.run(
          `UPDATE tasks SET
            status = 'completed',
            completed_at = COALESCE(completed_at, ?),
            verification_status = 'verified',
            verification_note = ?,
            verified_at = COALESCE(verified_at, ?),
            reward_claimed = TRUE,
            updated_at = ?
           WHERE id = ? AND user_id = ?`,
          ts,
          timerMet
            ? `Verified via ${Math.floor(current.elapsedSeconds / 60)}m activity timer`
            : "Confirmed digital activity completion",
          ts,
          ts,
          current.taskId,
          userId,
        );
      }
    } else {
      // Standalone activity anti-farm guards: daily cap, cooldown, and minimum focused duration
      const todayUtc = ts.slice(0, 10);
      const dayStats = await tx.get<{ total_gems: number; tx_count: number }>(
        `SELECT COALESCE(SUM(delta), 0) as total_gems, COUNT(*) as tx_count
         FROM gem_transactions
         WHERE user_id = ? AND tx_type = 'activity_reward' AND substr(CAST(created_at AS TEXT), 1, 10) = ?`,
        userId,
        todayUtc,
      );
      const earnedToday = Number(dayStats?.total_gems ?? 0);
      const countToday = Number(dayStats?.tx_count ?? 0);

      const lastRewardRow = await tx.get<{ created_at: string }>(
        `SELECT created_at FROM gem_transactions
         WHERE user_id = ? AND tx_type = 'activity_reward'
         ORDER BY created_at DESC LIMIT 1`,
        userId,
      );
      const withinCooldown =
        lastRewardRow &&
        nowMs - Date.parse(String(lastRewardRow.created_at)) < STANDALONE_ACTIVITY_REWARD_COOLDOWN_MS;

      const remainingDailyCap = Math.max(0, MAX_DAILY_STANDALONE_ACTIVITY_GEMS - earnedToday);

      // Require >= 60s tracked for repeated or multi-Gem standalone rewards; allow at most 1 short (<60s) or 0s confirmation per day with cooldown
      const meetsTrackingRule =
        current.elapsedSeconds >= MIN_STANDALONE_ACTIVITY_TRACKED_SECONDS ||
        (countToday === 0 && current.elapsedSeconds > 0);

      if (remainingDailyCap > 0 && !withinCooldown && meetsTrackingRule) {
        const durationReward =
          current.elapsedSeconds >= 45 * 60
            ? 3
            : current.elapsedSeconds >= 20 * 60
              ? 2
              : 1;
        const rawGems =
          current.elapsedSeconds < MIN_STANDALONE_ACTIVITY_TRACKED_SECONDS
            ? 1
            : durationReward;
        const finalGems = Math.min(rawGems, remainingDailyCap);

        const awardRes = await awardGemsIdempotentInTx(tx, userId, {
          delta: finalGems,
          txType: "activity_reward",
          sourceId: sessionId,
          dedupeKey: `activity_reward:${sessionId}`,
          description: `Completed digital activity: ${current.title} (+${finalGems} Gem${finalGems === 1 ? "" : "s"})`,
        });
        rewardGems = awardRes.awarded ? finalGems : 0;
      }
    }

    await tx.run(
      `UPDATE digital_activity_sessions
       SET gems_awarded = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      rewardGems,
      ts,
      sessionId,
      userId,
    );

    return {
      session: mapActivitySession(
        (await tx.get<Record<string, unknown>>(
          "SELECT * FROM digital_activity_sessions WHERE id = ? AND user_id = ?",
          sessionId,
          userId,
        ))!,
      ),
      gemsAwarded: rewardGems,
    };
  });
}

// ==========================================
// Friends Ranking & Private Competition Groups
// ==========================================

export async function ensureReferralCode(userId: string): Promise<string> {
  const row = await dbGet<{ referral_code?: string | null }>(
    "SELECT referral_code FROM profiles WHERE user_id = ?",
    userId,
  );
  if (row?.referral_code) return String(row.referral_code);

  const code = `TSK-${generateOpaqueToken(4).slice(0, 6).toUpperCase()}`;
  await dbRun(
    "UPDATE profiles SET referral_code = ?, updated_at = ? WHERE user_id = ?",
    code,
    nowIso(),
    userId,
  );
  return code;
}

export async function listUserFriendGroups(userId: string): Promise<FriendGroupRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    `SELECT g.*, m.share_stats,
            (SELECT COUNT(*) FROM friend_group_members m2 WHERE m2.group_id = g.id) as member_count
     FROM friend_groups g
     JOIN friend_group_members m ON m.group_id = g.id
     WHERE m.user_id = ?
     ORDER BY g.created_at DESC`,
    userId,
  );

  return rows.map((r) => ({
    id: String(r.id),
    ownerUserId: String(r.owner_user_id),
    name: String(r.name),
    inviteCode: String(r.invite_code),
    memberCount: Number(r.member_count ?? 1),
    myShareStats: Boolean(r.share_stats),
    createdAt: String(r.created_at),
  }));
}

export async function createFriendGroup(
  userId: string,
  name: string,
): Promise<FriendGroupRecord> {
  const ts = nowIso();
  const id = crypto.randomUUID();
  const inviteCode = `GRP-${generateOpaqueToken(4).slice(0, 6).toUpperCase()}`;

  await dbRun(
    `INSERT INTO friend_groups (id, owner_user_id, name, invite_code, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    sanitizeText(name, 80),
    inviteCode,
    ts,
    ts,
  );

  await dbRun(
    `INSERT INTO friend_group_members (id, group_id, user_id, joined_via, share_stats, joined_at)
     VALUES (?, ?, ?, 'owner', TRUE, ?)`,
    crypto.randomUUID(),
    id,
    userId,
    ts,
  );

  return {
    id,
    ownerUserId: userId,
    name: sanitizeText(name, 80),
    inviteCode,
    memberCount: 1,
    myShareStats: true,
    createdAt: ts,
  };
}

export async function joinFriendGroupByCode(
  userId: string,
  rawCode: string,
): Promise<{ group: FriendGroupRecord | null; error?: string; alreadyMember?: boolean }> {
  const code = rawCode.trim().toUpperCase();
  const ts = nowIso();

  let groupRow = await dbGet<Record<string, unknown>>(
    "SELECT * FROM friend_groups WHERE upper(invite_code) = ?",
    code,
  );

  let joinedVia = "invite_code";
  if (!groupRow) {
    // Also support joining via a friend's personal referral code (zero automatic point bonus)
    const refOwner = await dbGet<{ user_id: string; full_name: string }>(
      "SELECT user_id, full_name FROM profiles WHERE upper(referral_code) = ?",
      code,
    );
    if (!refOwner) {
      return { group: null, error: "No group or friend referral code matched that code." };
    }
    if (refOwner.user_id === userId) {
      return { group: null, error: "You cannot join your own referral code." };
    }
    joinedVia = "referral_code";

    const existingOwnerGroup = await dbGet<Record<string, unknown>>(
      "SELECT * FROM friend_groups WHERE owner_user_id = ? ORDER BY created_at ASC LIMIT 1",
      refOwner.user_id,
    );
    if (existingOwnerGroup) {
      groupRow = existingOwnerGroup;
    } else {
      const created = await createFriendGroup(
        refOwner.user_id,
        `${refOwner.full_name.split(" ")[0]}'s Circle`,
      );
      groupRow = (await dbGet<Record<string, unknown>>(
        "SELECT * FROM friend_groups WHERE id = ?",
        created.id,
      ))!;
    }
  }

  const groupId = String(groupRow.id);
  const existingMem = await dbGet(
    "SELECT id FROM friend_group_members WHERE group_id = ? AND user_id = ?",
    groupId,
    userId,
  );

  if (!existingMem) {
    await dbRun(
      `INSERT INTO friend_group_members (id, group_id, user_id, joined_via, share_stats, joined_at)
       VALUES (?, ?, ?, ?, TRUE, ?)`,
      crypto.randomUUID(),
      groupId,
      userId,
      joinedVia,
      ts,
    );
  }

  const groups = await listUserFriendGroups(userId);
  return {
    group: groups.find((g) => g.id === groupId) || null,
    alreadyMember: Boolean(existingMem),
  };
}

export async function updateGroupMembership(
  userId: string,
  groupId: string,
  action: { leave?: boolean; shareStats?: boolean },
): Promise<boolean> {
  const mem = await dbGet(
    "SELECT id FROM friend_group_members WHERE group_id = ? AND user_id = ?",
    groupId,
    userId,
  );
  if (!mem) return false;

  if (action.leave) {
    await dbRun(
      "DELETE FROM friend_group_members WHERE group_id = ? AND user_id = ?",
      groupId,
      userId,
    );
    return true;
  }

  if (action.shareStats !== undefined) {
    await dbRun(
      "UPDATE friend_group_members SET share_stats = ? WHERE group_id = ? AND user_id = ?",
      dbBool(Boolean(action.shareStats)),
      groupId,
      userId,
    );
  }
  return true;
}

export async function getGroupLeaderboard(
  userId: string,
  groupId: string,
  period: "daily" | "weekly" | "monthly",
  timezone = "UTC",
): Promise<{ entries: FriendLeaderboardEntry[]; error?: string }> {
  const membership = await dbGet(
    "SELECT id FROM friend_group_members WHERE group_id = ? AND user_id = ?",
    groupId,
    userId,
  );
  if (!membership) {
    return { entries: [], error: "You must be a member of this group to view its leaderboard." };
  }

  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const today = getTodayDateString(safeTz);
  const startDate =
    period === "daily"
      ? today
      : period === "weekly"
        ? addDaysToDateString(today, -6)
        : addDaysToDateString(today, -29);
  const rangeStartIso = zonedWallClockToUtc(startDate, "00:00", safeTz).toISOString();
  const rangeEndExclusiveIso = zonedWallClockToUtc(
    addDaysToDateString(today, 1),
    "00:00",
    safeTz,
  ).toISOString();

  const members = await dbAll<{
    user_id: string;
    share_stats: number | boolean;
    full_name: string;
    current_streak: number;
  }>(
    `SELECT m.user_id, m.share_stats, p.full_name, COALESCE(s.current_streak, 0) as current_streak
     FROM friend_group_members m
     JOIN profiles p ON p.user_id = m.user_id
     LEFT JOIN user_streaks s ON s.user_id = m.user_id
     WHERE m.group_id = ?`,
    groupId,
  );

  const sharedUserIds = members
    .filter((m) => Boolean(m.share_stats) || m.user_id === userId)
    .map((m) => m.user_id);

  const taskCountMap = new Map<string, number>();
  const gemSumMap = new Map<string, number>();
  const habitCountMap = new Map<string, number>();

  if (sharedUserIds.length > 0) {
    const placeholders = sharedUserIds.map(() => "?").join(", ");
    const [taskRows, gemRows, habitRows] = await Promise.all([
      dbAll<{ user_id: string; cnt: number }>(
        `SELECT user_id, COUNT(*) as cnt
         FROM tasks
         WHERE user_id IN (${placeholders})
           AND status = 'completed'
           AND verification_status = 'verified'
           AND scheduled_date >= ?
           AND scheduled_date <= ?
         GROUP BY user_id`,
        ...sharedUserIds,
        startDate,
        today,
      ),
      dbAll<{ user_id: string; total: number }>(
        `SELECT user_id, COALESCE(SUM(delta), 0) as total
         FROM gem_transactions
         WHERE user_id IN (${placeholders})
           AND delta > 0
           AND tx_type IN ('task_reward', 'activity_reward', 'habit_bonus')
           AND created_at >= ?
           AND created_at < ?
         GROUP BY user_id`,
        ...sharedUserIds,
        rangeStartIso,
        rangeEndExclusiveIso,
      ),
      dbAll<{ user_id: string; cnt: number }>(
        `SELECT user_id, COUNT(*) as cnt
         FROM habit_logs
         WHERE user_id IN (${placeholders})
           AND completed_date >= ?
           AND completed_date <= ?
         GROUP BY user_id`,
        ...sharedUserIds,
        startDate,
        today,
      ),
    ]);

    for (const r of taskRows) taskCountMap.set(r.user_id, Number(r.cnt ?? 0));
    for (const r of gemRows) gemSumMap.set(r.user_id, Number(r.total ?? 0));
    for (const r of habitRows) habitCountMap.set(r.user_id, Number(r.cnt ?? 0));
  }

  const rawEntries = members.map((m) => {
    const isSelf = m.user_id === userId;
    const share = Boolean(m.share_stats) || isSelf;

    if (!share) {
      return {
        userId: m.user_id,
        fullName: m.full_name,
        tasksCompleted: 0,
        gemsEarned: 0,
        currentStreak: 0,
        habitsCompleted: 0,
        score: 0,
        rank: 0,
        isCurrentUser: isSelf,
        achievements: ["Private Mode"],
      };
    }

    const tasksCompleted = taskCountMap.get(m.user_id) ?? 0;
    const gemsEarned = gemSumMap.get(m.user_id) ?? 0;
    const habitsCompleted = habitCountMap.get(m.user_id) ?? 0;
    const currentStreak = Number(m.current_streak ?? 0);

    const score =
      tasksCompleted * 10 +
      gemsEarned * 5 +
      habitsCompleted * 4 +
      (period === "daily" ? 0 : currentStreak * 2);

    const achievements: string[] = [];
    if (currentStreak >= 3) achievements.push(`${currentStreak}d Streak`);
    if (gemsEarned >= 10) achievements.push("Gem Collector");
    if (tasksCompleted >= 5) achievements.push("Verified Finisher");
    if (habitsCompleted >= 5) achievements.push("Habit Builder");

    return {
      userId: m.user_id,
      fullName: m.full_name,
      tasksCompleted,
      gemsEarned,
      currentStreak,
      habitsCompleted,
      score,
      rank: 0,
      isCurrentUser: isSelf,
      achievements,
    };
  });

  rawEntries.sort(
    (a, b) =>
      b.score - a.score ||
      b.tasksCompleted - a.tasksCompleted ||
      b.gemsEarned - a.gemsEarned ||
      a.fullName.localeCompare(b.fullName),
  );

  return {
    entries: rawEntries.map((e, i) => ({ ...e, rank: i + 1 })),
  };
}

// ==========================================
// Smart Habit Tracker
// ==========================================

export async function createHabit(
  userId: string,
  input: {
    title: string;
    category: HabitCategory;
    frequency: "daily" | "weekly";
    targetDaysPerWeek: number;
    reminderTime?: string | null;
  },
): Promise<HabitRecord> {
  const id = crypto.randomUUID();
  const ts = nowIso();
  await dbRun(
    `INSERT INTO habits (id, user_id, title, category, frequency, target_days_per_week, reminder_time, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?)`,
    id,
    userId,
    sanitizeText(input.title, 140),
    input.category,
    input.frequency,
    input.targetDaysPerWeek,
    input.reminderTime ?? null,
    ts,
    ts,
  );
  return (await listHabitsWithStats(userId)).find((h) => h.id === id)!;
}

export async function listHabitsWithStats(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<HabitRecord[]> {
  const today = getTodayDateString(timezone, now);
  const weekStart = addDaysToDateString(today, -6);
  const monthStart = addDaysToDateString(today, -29);

  const [habitRows, logRows] = await Promise.all([
    dbAll<Record<string, unknown>>(
      "SELECT * FROM habits WHERE user_id = ? AND is_active = TRUE ORDER BY created_at DESC",
      userId,
    ),
    dbAll<{ habit_id: string; completed_date: string }>(
      "SELECT habit_id, completed_date FROM habit_logs WHERE user_id = ?",
      userId,
    ),
  ]);

  const logsByHabit = new Map<string, Set<string>>();
  for (const l of logRows) {
    if (!logsByHabit.has(l.habit_id)) logsByHabit.set(l.habit_id, new Set());
    logsByHabit.get(l.habit_id)!.add(l.completed_date);
  }

  return habitRows.map((h) => {
    const id = String(h.id);
    const datesSet = logsByHabit.get(id) ?? new Set<string>();
    const sorted = Array.from(datesSet).sort();

    // Consecutive streak up to today or yesterday
    let currentStreak = 0;
    let cursor = datesSet.has(today) ? today : addDaysToDateString(today, -1);
    while (datesSet.has(cursor)) {
      currentStreak += 1;
      cursor = addDaysToDateString(cursor, -1);
    }

    // Longest consecutive run across history
    let longestStreak = 0;
    let run = 0;
    let prev: string | null = null;
    for (const d of sorted) {
      if (prev && addDaysToDateString(prev, 1) === d) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prev = d;
    }

    const weeklyCompletions = sorted.filter((d) => d >= weekStart && d <= today).length;
    const monthlyCompletions = sorted.filter((d) => d >= monthStart && d <= today).length;
    const frequency = (h.frequency as "daily" | "weekly") || "daily";
    const targetDaysPerWeek = Number(h.target_days_per_week ?? 7);
    const expected30d =
      frequency === "daily" ? 30 : Math.max(1, Math.round((targetDaysPerWeek / 7) * 30));
    const consistencyRate30d = Math.min(100, Math.round((monthlyCompletions / expected30d) * 100));

    return {
      id,
      userId,
      title: String(h.title),
      category: h.category as HabitCategory,
      frequency,
      targetDaysPerWeek,
      reminderTime: h.reminder_time ? String(h.reminder_time) : null,
      isActive: Boolean(h.is_active),
      completedToday: datesSet.has(today),
      currentStreak,
      longestStreak,
      weeklyCompletions,
      monthlyCompletions,
      consistencyRate30d,
      recentDates: sorted.filter((d) => d >= monthStart),
      createdAt: String(h.created_at),
      updatedAt: String(h.updated_at),
    };
  });
}

export async function toggleHabitCompletion(
  userId: string,
  habitId: string,
  timezone = "UTC",
  dateStr?: string,
): Promise<{ habit: HabitRecord | null; completed: boolean }> {
  const targetDate = dateStr || getTodayDateString(timezone);
  const completed = await withDbTransaction(async (tx) => {
    const exists = await tx.get(
      "SELECT id FROM habits WHERE id = ? AND user_id = ?",
      habitId,
      userId,
    );
    if (!exists) return null;

    const del = await tx.run(
      "DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?",
      habitId,
      userId,
      targetDate,
    );
    if (del.changes > 0) {
      return false;
    }

    await tx.run(
      `INSERT INTO habit_logs (id, habit_id, user_id, completed_date, completed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(habit_id, completed_date) DO NOTHING`,
      crypto.randomUUID(),
      habitId,
      userId,
      targetDate,
      nowIso(),
    );
    return true;
  });

  if (completed === null) return { habit: null, completed: false };

  return {
    habit: (await listHabitsWithStats(userId, timezone)).find((h) => h.id === habitId) ?? null,
    completed,
  };
}

export async function deleteHabit(userId: string, habitId: string): Promise<boolean> {
  const res = await dbRun(
    "DELETE FROM habits WHERE id = ? AND user_id = ?",
    habitId,
    userId,
  );
  return res.changes > 0;
}

async function createHabitReminderNotifications(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<NotificationRecord[]> {
  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const today = getTodayDateString(safeTz, now);
  const hhmm = getCurrentTimeString(safeTz, now);

  const habits = await listHabitsWithStats(userId, safeTz, now);
  const created: NotificationRecord[] = [];

  for (const h of habits) {
    if (h.completedToday || !h.reminderTime || h.reminderTime > hhmm) continue;
    const marker = `[habit:${h.id}:${today}]`;
    const notif = await withDbTransaction(async (tx) => {
      if (isPostgresMode()) {
        await tx.get(
          "SELECT id FROM habits WHERE id = ? AND user_id = ? FOR UPDATE",
          h.id,
          userId,
        );
      }
      const dup = await tx.get(
        "SELECT id FROM notifications WHERE user_id = ? AND kind = 'reminder' AND body LIKE ?",
        userId,
        `%${marker}%`,
      );
      if (dup) return null;

      const notifId = crypto.randomUUID();
      const title = `Habit Reminder: ${h.title}`;
      const body = `Keep your ${h.currentStreak}-day habit streak going today. ${marker}`;
      const ts = nowIso();

      await tx.run(
        `INSERT INTO notifications (id, user_id, reminder_id, task_id, title, body, kind, is_read, created_at)
         VALUES (?, ?, NULL, NULL, ?, ?, 'reminder', FALSE, ?)`,
        notifId,
        userId,
        title,
        body,
        ts,
      );
      return {
        id: notifId,
        userId,
        reminderId: null,
        taskId: null,
        title,
        body,
        kind: "reminder" as const,
        isRead: false,
        readAt: null,
        actionTaken: null,
        createdAt: ts,
      };
    });
    if (notif) created.push(notif);
  }
  return created;
}

export async function queueIncompleteHabitReminders(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<number> {
  const created = await createHabitReminderNotifications(userId, timezone, now);
  return created.length;
}

export async function processDueHabitReminders(
  now = new Date(),
  userId?: string,
): Promise<Array<{ userId: string; notification: NotificationRecord }>> {
  const userRows = userId
    ? await dbAll<{ user_id: string; timezone: string }>(
        `SELECT DISTINCT h.user_id, COALESCE(p.timezone, 'UTC') as timezone
         FROM habits h
         LEFT JOIN profiles p ON p.user_id = h.user_id
         WHERE h.user_id = ? AND h.is_active = TRUE AND h.reminder_time IS NOT NULL`,
        userId,
      )
    : await dbAll<{ user_id: string; timezone: string }>(
        `SELECT DISTINCT h.user_id, COALESCE(p.timezone, 'UTC') as timezone
         FROM habits h
         LEFT JOIN profiles p ON p.user_id = h.user_id
         WHERE h.is_active = TRUE AND h.reminder_time IS NOT NULL`,
      );

  const delivered: Array<{ userId: string; notification: NotificationRecord }> = [];
  const CHUNK_SIZE = 5;
  for (let i = 0; i < userRows.length; i += CHUNK_SIZE) {
    const batch = userRows.slice(i, i + CHUNK_SIZE);
    const batchResults = await Promise.all(
      batch.map(async (row) => {
        const notifications = await createHabitReminderNotifications(
          row.user_id,
          row.timezone || "UTC",
          now,
        );
        return notifications.map((notification) => ({ userId: row.user_id, notification }));
      }),
    );
    for (const items of batchResults) {
      delivered.push(...items);
    }
  }
  return delivered;
}

// ==========================================
// Weekly Productivity Reports
// ==========================================

export function getIsoWeekKey(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export async function computeWeeklyProductivityReport(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<WeeklyProductivityReport> {
  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const rangeEnd = getTodayDateString(safeTz, now);
  const rangeStart = addDaysToDateString(rangeEnd, -6);
  const weekKey = getIsoWeekKey(rangeEnd);
  const gemRangeStartIso = zonedWallClockToUtc(rangeStart, "00:00", safeTz).toISOString();
  const gemRangeEndExclusiveIso = zonedWallClockToUtc(
    addDaysToDateString(rangeEnd, 1),
    "00:00",
    safeTz,
  ).toISOString();

  const [weekTasks, gemAgg, streakRow, habits] = await Promise.all([
    dbAll<{
      scheduled_date: string;
      status: string;
      category_name: string;
    }>(
      "SELECT scheduled_date, status, category_name FROM tasks WHERE user_id = ? AND scheduled_date >= ? AND scheduled_date <= ?",
      userId,
      rangeStart,
      rangeEnd,
    ),
    dbGet<{ earned: number; spent: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) as earned,
         COALESCE(SUM(CASE WHEN delta < 0 THEN ABS(delta) ELSE 0 END), 0) as spent
       FROM gem_transactions
       WHERE user_id = ? AND created_at >= ? AND created_at < ?`,
      userId,
      gemRangeStartIso,
      gemRangeEndExclusiveIso,
    ),
    dbGet<{ current_streak?: number; longest_streak?: number }>(
      "SELECT current_streak, longest_streak FROM user_streaks WHERE user_id = ?",
      userId,
    ),
    listHabitsWithStats(userId, safeTz, now),
  ]);

  const tasksCompleted = weekTasks.filter((t) => t.status === "completed").length;
  const tasksRemaining = weekTasks.filter((t) => t.status === "pending").length;
  const totalInRange = weekTasks.length;
  const weeklyProductivityPct =
    totalInRange > 0 ? Math.round((tasksCompleted / totalInRange) * 100) : 0;
  const habitsCompleted = habits.reduce((acc, h) => acc + h.weeklyCompletions, 0);
  const habitExpected = habits.reduce(
    (acc, h) => acc + (h.frequency === "daily" ? 7 : h.targetDaysPerWeek),
    0,
  );
  const habitConsistencyPct =
    habitExpected > 0 ? Math.min(100, Math.round((habitsCompleted / habitExpected) * 100)) : 0;

  const dailyOverview: WeeklyProductivityReport["dailyOverview"] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = addDaysToDateString(rangeEnd, -i);
    const dayTasks = weekTasks.filter((t) => t.scheduled_date === d);
    const label = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(`${d}T12:00:00Z`));
    dailyOverview.push({
      date: d,
      label,
      completed: dayTasks.filter((t) => t.status === "completed").length,
      total: dayTasks.length,
    });
  }

  const suggestions: string[] = [];
  if (tasksRemaining > tasksCompleted) {
    suggestions.push(
      "You have more remaining tasks than completed ones this week—try splitting Hard tasks into smaller Easy/Medium steps.",
    );
  }
  if (weeklyProductivityPct >= 80) {
    suggestions.push(
      "Great consistency! Keep 10+ Gems reserved for a Streak Freeze on busy days.",
    );
  } else if (totalInRange === 0) {
    suggestions.push("Schedule at least 1–2 small daily tasks to build momentum and daily streaks.");
  }
  if (habits.length > 0 && habitConsistencyPct < 60) {
    suggestions.push(
      "Set reminder times on your incomplete habits to boost weekly consistency above 70%.",
    );
  }
  if (suggestions.length === 0) {
    suggestions.push("Steady progress—review upcoming deadlines in Calendar before Monday starts.");
  }

  return {
    weekKey,
    rangeStart,
    rangeEnd,
    tasksCompleted,
    tasksRemaining,
    weeklyProductivityPct,
    gemsEarned: Number(gemAgg?.earned ?? 0),
    gemsSpent: Number(gemAgg?.spent ?? 0),
    currentStreak: Number(streakRow?.current_streak ?? 0),
    longestStreak: Number(streakRow?.longest_streak ?? 0),
    habitsCompleted,
    habitConsistencyPct,
    dailyOverview,
    suggestions,
  };
}

export async function listWeeklyReportLogs(
  userId: string,
): Promise<WeeklyProductivityReport[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM weekly_reports_log WHERE user_id = ? ORDER BY sent_at DESC LIMIT 12",
    userId,
  );
  return rows.map((r) => {
    const parsed = JSON.parse(String(r.summary_json)) as WeeklyProductivityReport;
    return {
      ...parsed,
      deliveryStatus: String(r.delivery_status),
      sentAt: String(r.sent_at),
    };
  });
}

export async function dispatchWeeklyReportForUser(
  userId: string,
  options?: { force?: boolean; now?: Date },
): Promise<{
  status: "sent" | "local_preview" | "skipped_duplicate" | "skipped_disabled" | "failed";
  report: WeeklyProductivityReport;
  error?: string;
}> {
  const now = options?.now ?? new Date();
  const userRow = await dbGet<{
    email: string;
    full_name: string;
    timezone: string;
    weekly_report_enabled: boolean | number;
  }>(
    `SELECT u.email, p.full_name, p.timezone, pr.weekly_report_enabled
     FROM users u
     JOIN profiles p ON p.user_id = u.id
     JOIN user_preferences pr ON pr.user_id = u.id
     WHERE u.id = ?`,
    userId,
  );

  if (!userRow) {
    throw new Error("User not found");
  }

  const report = await computeWeeklyProductivityReport(userId, userRow.timezone || "UTC", now);

  if (!options?.force && !userRow.weekly_report_enabled) {
    return { status: "skipped_disabled", report };
  }

  const existing = await dbGet<{ id: string }>(
    "SELECT id FROM weekly_reports_log WHERE user_id = ? AND week_key = ?",
    userId,
    report.weekKey,
  );

  if (existing && !options?.force) {
    return { status: "skipped_duplicate", report };
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const insightsUrl = `${appUrl}/insights?tab=reports`;
  const textBody = [
    `Hi ${userRow.full_name},`,
    `Here is your TASKER Weekly Productivity Report (${report.rangeStart} to ${report.rangeEnd}):`,
    `- Tasks Completed: ${report.tasksCompleted} (${report.weeklyProductivityPct}% completion rate)`,
    `- Remaining Tasks: ${report.tasksRemaining}`,
    `- Gems Earned / Spent: +${report.gemsEarned} / -${report.gemsSpent}`,
    `- Current / Longest Streak: ${report.currentStreak}d / ${report.longestStreak}d`,
    `- Habit Completions: ${report.habitsCompleted} (${report.habitConsistencyPct}% consistency)`,
    "",
    "Suggestions:",
    ...report.suggestions.map((s) => `* ${s}`),
  ].join("\n");

  const htmlBody = `
    <h2>TASKER Weekly Productivity Report (${report.weekKey})</h2>
    <p>Hi ${sanitizeText(userRow.full_name, 100)}, here is your summary for ${report.rangeStart} to ${report.rangeEnd}:</p>
    <ul>
      <li><strong>Completed:</strong> ${report.tasksCompleted} (${report.weeklyProductivityPct}%)</li>
      <li><strong>Remaining:</strong> ${report.tasksRemaining}</li>
      <li><strong>Gems Earned / Spent:</strong> +${report.gemsEarned} / -${report.gemsSpent}</li>
      <li><strong>Streak:</strong> ${report.currentStreak} days (Best: ${report.longestStreak} days)</li>
      <li><strong>Habits:</strong> ${report.habitsCompleted} completed (${report.habitConsistencyPct}% consistency)</li>
    </ul>
    <p><strong>Suggestions:</strong> ${report.suggestions.map((s) => sanitizeText(s, 300)).join(" ")}</p>
    <p><a href="${insightsUrl}">View full report in TASKER</a></p>
  `;

  const ts = nowIso();
  try {
    const emailRes = await sendTransactionalEmail({
      to: userRow.email,
      subject: `Your TASKER Weekly Productivity Report (${report.weekKey})`,
      text: textBody,
      html: htmlBody,
      actionUrl: insightsUrl,
    });

    const deliveryStatus = emailRes.deliveredVia === "smtp" ? "sent" : "local_preview";
    if (existing) {
      await dbRun(
        `UPDATE weekly_reports_log SET delivery_status = ?, delivery_channel = ?, summary_json = ?, sent_at = ?, error_message = NULL WHERE id = ?`,
        deliveryStatus,
        emailRes.deliveredVia,
        JSON.stringify(report),
        ts,
        existing.id,
      );
    } else {
      await dbRun(
        `INSERT INTO weekly_reports_log (id, user_id, week_key, range_start, range_end, delivery_status, delivery_channel, summary_json, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        userId,
        report.weekKey,
        report.rangeStart,
        report.rangeEnd,
        deliveryStatus,
        emailRes.deliveredVia,
        JSON.stringify(report),
        ts,
      );
    }
    return { status: deliveryStatus, report };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Email dispatch failed";
    if (!existing) {
      await dbRun(
        `INSERT INTO weekly_reports_log (id, user_id, week_key, range_start, range_end, delivery_status, delivery_channel, error_message, summary_json, sent_at)
         VALUES (?, ?, ?, ?, ?, 'failed', 'smtp', ?, ?, ?)`,
        crypto.randomUUID(),
        userId,
        report.weekKey,
        report.rangeStart,
        report.rangeEnd,
        msg,
        JSON.stringify(report),
        ts,
      );
    }
    return { status: "failed", report, error: msg };
  }
}

export async function processDueWeeklyReports(now = new Date()): Promise<number> {
  const rows = await dbAll<{ id: string; timezone: string; weekly_report_day: number }>(
    `SELECT u.id, p.timezone, pr.weekly_report_day
     FROM users u
     JOIN profiles p ON p.user_id = u.id
     JOIN user_preferences pr ON pr.user_id = u.id
     WHERE pr.weekly_report_enabled = TRUE`,
  );

  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dueRows = rows.filter((row) => {
    const rawTz = row.timezone || "UTC";
    const tz = isValidTimeZone(rawTz) ? rawTz : "UTC";
    const weekdayName = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: tz,
    }).format(now);
    const currentDay = dayMap[weekdayName] ?? 0;
    return currentDay === Number(row.weekly_report_day ?? 0);
  });

  let sentCount = 0;
  for (let i = 0; i < dueRows.length; i += 5) {
    const batch = dueRows.slice(i, i + 5);
    const results = await Promise.all(
      batch.map((row) => dispatchWeeklyReportForUser(row.id, { now })),
    );
    for (const res of results) {
      if (res.status === "sent" || res.status === "local_preview") {
        sentCount += 1;
      }
    }
  }
  return sentCount;
}
