import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detectSeasonForDate, SEASON_THEMES } from "../src/lib/seasons";
import {
  addDaysToDateString,
  findOverlappingTasks,
  zonedWallClockToUtc,
} from "../src/lib/dates";
import { generateOccurrenceDates } from "../src/lib/recurrence";
import { buildIcsCalendar, parseIcsEvents } from "../src/lib/ics";
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  sendTransactionalEmail,
} from "../src/lib/email";
import { dbBool, isPostgresMode } from "../src/lib/db/client";
import {
  getDatabaseUrl,
  parsePostgresConnectionConfig,
  sanitizePgConnectionString,
} from "../src/lib/db/postgres";
import {
  isValidUploadedFileContent,
  readUserAttachment,
  saveUserAttachment,
  StorageConfigError,
} from "../src/lib/storage";
import { isWebPushConfigured } from "../src/lib/push";
import {
  createSignedCalendarState,
  createSignedOAuthState,
  getCanonicalRequestOrigin,
  getRequestOrigin,
  hashPassword,
  isSessionSecretConfigured,
  SessionSecretConfigError,
  verifyPassword,
  verifySameOriginRequest,
  verifySignedCalendarState,
  verifySignedOAuthState,
} from "../src/lib/security";
import { resetDbForTests } from "../src/lib/db/sqlite";
import {
  applyReminderAction,
  consumeAuthToken,
  consumeOAuthStateRecord,
  createAuthToken,
  createNote,
  createRoutine,
  createOAuthStateRecord,
  createSessionRecord,
  createTaskWithRecurrence,
  createUserAccount,
  deleteSessionByToken,
  deleteTaskById,
  deleteRoutine,
  deleteUserAccount,
  evaluateUserStreak,
  exportUserData,
  findOrCreateGoogleUser,
  findUserById,
  getAuthenticatedUserById,
  getIdempotencyKeyResult,
  getProductivityInsights,
  getSessionUserByToken,
  getTaskById,
  getTaskStatusesByIds,
  inspectSessionByToken,
  listNotifications,
  listNotes,
  listRoutines,
  listStreakFines,
  listTaskHistory,
  listTasks,
  listUserActiveSessions,
  markEmailVerified,
  saveIdempotencyKeyResult,
  MAX_ACTIVE_DEVICES_MESSAGE,
  MAX_ACTIVE_DEVICES_PER_USER,
  MaxActiveDevicesError,
  resetUserStreak,
  revokeAllUserSessions,
  revokeOtherUserSessions,
  revokeUserSessionById,
  SESSION_ABSOLUTE_MAX_MS,
  SESSION_INACTIVITY_MAX_MS,
  toggleRoutineCompletedToday,
  TaskVerificationError,
  TaskConflictError,
  unfreezeUserStreakWithFine,
  updatePreferences,
  updateTaskById,
  updateUserPasswordHash,
  validateAuthToken,
} from "../src/lib/db/repository";
import {
  awardGemsIdempotent,
  computeWeeklyProductivityReport,
  createActivitySession,
  createFriendGroup,
  createHabit,
  dispatchWeeklyReportForUser,
  ensureReferralCode,
  getGroupLeaderboard,
  getUserGems,
  joinFriendGroupByCode,
  listGemTransactions,
  listHabitsWithStats,
  purchaseStreakFreezeWithGems,
  queueIncompleteHabitReminders,
  spendGemsForStreakUnfreeze,
  toggleHabitCompletion,
  updateActivitySession,
} from "../src/lib/db/gamification-repo";
import { checkRateLimit, checkRateLimitPersistent, getClientIp } from "../src/lib/rate-limit";
import {
  alarmCreateSchema,
  preferencesUpdateSchema,
  profileUpdateSchema,
  taskCreateSchema,
  taskUpdateSchema,
} from "../src/lib/validation";
import {
  formatLocalizedDate,
  formatLocalizedNumber,
  getDictionary,
  getLocaleTag,
  LANGUAGE_OPTIONS,
  normalizeAppLanguage,
  translate,
  translateCategoryName,
  translatePriorityLabel,
} from "../src/lib/i18n";
import { processAssistantCommand } from "../src/lib/assistant";
import { processDueReminders } from "../src/lib/reminders";
import {
  AUTH_UTILITY_ROUTES,
  PRIVATE_APP_ROUTES,
  sanitizePostLoginRedirect,
} from "../src/lib/seo";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";

const tempDbPath = path.join(os.tmpdir(), `seasona-test-${Date.now()}.db`);

beforeAll(() => {
  process.env.SEASONA_DB_PATH = tempDbPath;
  resetDbForTests();
});

afterAll(() => {
  resetDbForTests();
  if (fs.existsSync(tempDbPath)) {
    try {
      fs.unlinkSync(tempDbPath);
    } catch {
      // ignore on windows if lock lingering
    }
  }
});

describe("Seasonal Detection Engine", () => {
  it("detects Indian seasonal calendar accurately", () => {
    expect(detectSeasonForDate(new Date("2026-02-15T10:00:00Z"), "indian")).toBe("spring");
    expect(detectSeasonForDate(new Date("2026-05-10T10:00:00Z"), "indian")).toBe("summer");
    expect(detectSeasonForDate(new Date("2026-07-20T10:00:00Z"), "indian")).toBe("monsoon");
    expect(detectSeasonForDate(new Date("2026-12-12T10:00:00Z"), "indian")).toBe("winter");
  });

  it("supports Northern and Southern hemisphere calendars and season videos", () => {
    expect(detectSeasonForDate(new Date("2026-07-10T12:00:00Z"), "northern")).toBe("summer");
    expect(detectSeasonForDate(new Date("2026-07-10T12:00:00Z"), "southern")).toBe("winter");
    expect(SEASON_THEMES.winter.youtubeVideoId).toBe("nz7UGgr5epQ");
    expect(SEASON_THEMES.monsoon.youtubeVideoId).toBe("bh8DnWarjR4");
    expect(SEASON_THEMES.summer.youtubeVideoId).toBe("u_gD5ErXOvc");
    expect(SEASON_THEMES.spring.youtubeVideoId).toBe("iKbrOiZJyH0");
  });
});

describe("Timezone, Leap Years, Calendar Math & Conflict Detection", () => {
  it("converts wall-clock time to UTC accurately for Asia/Kolkata (+05:30)", () => {
    const utc = zonedWallClockToUtc("2026-12-12", "19:30", "Asia/Kolkata");
    expect(utc.toISOString()).toBe("2026-12-12T14:00:00.000Z");
  });

  it("handles leap years, month lengths, and year transitions accurately", () => {
    // 2024 & 2028 are leap years (Feb 29 exists), 2026 is non-leap (Feb 28 -> Mar 1)
    expect(addDaysToDateString("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysToDateString("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysToDateString("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDaysToDateString("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDateString("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("detects overlapping scheduled tasks without blocking non-overlapping or completed tasks", () => {
    const existing = [
      {
        id: "t1",
        title: "College work",
        scheduledDate: "2026-12-14",
        startTime: "09:00",
        endTime: "10:30",
        status: "pending",
      },
      {
        id: "t2",
        title: "Finished task",
        scheduledDate: "2026-12-14",
        startTime: "09:15",
        endTime: "09:45",
        status: "completed",
      },
    ];

    const conflicts = findOverlappingTasks(
      { scheduledDate: "2026-12-14", startTime: "09:30", endTime: "10:00" },
      existing,
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].title).toBe("College work");

    const noConflicts = findOverlappingTasks(
      { scheduledDate: "2026-12-14", startTime: "10:30", endTime: "11:30" },
      existing,
    );
    expect(noConflicts).toHaveLength(0);
  });

  it("generates weekday occurrences without weekend dates", () => {
    const dates = generateOccurrenceDates(
      "2026-12-14",
      {
        frequency: "weekdays",
        intervalValue: 1,
        daysOfWeek: [],
        dayOfMonth: null,
        monthOfYear: null,
        endDate: "2026-12-21",
        countLimit: null,
      },
    );
    expect(dates).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-21",
    ]);
  });

  it("clamps monthly recurrence on day 31 safely across shorter months", () => {
    const dates = generateOccurrenceDates(
      "2026-01-31",
      {
        frequency: "monthly",
        intervalValue: 1,
        daysOfWeek: [],
        dayOfMonth: 31,
        monthOfYear: null,
        endDate: null,
        countLimit: 3,
      },
      120,
      3,
    );
    expect(dates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });
});

describe("ICS Export & Import Roundtrip", () => {
  it("builds valid VCALENDAR and parses events back", () => {
    const ics = buildIcsCalendar([
      {
        id: "t-1",
        userId: "u-1",
        categoryId: null,
        categoryName: "Health",
        recurringRuleId: null,
        parentTaskId: null,
        title: "Morning Walk",
        description: "Walk in the park",
        notes: "",
        scheduledDate: "2026-12-15",
        startTime: "07:30",
        endTime: "08:00",
        timezone: "UTC",
        priority: "medium",
        status: "pending",
        completedAt: null,
        skippedAt: null,
        attachmentName: null,
        attachmentUrl: null,
        attachmentSize: null,
        attachmentType: null,
        googleEventId: null,
        isBreak: false,
        difficulty: "easy",
        verificationMethod: "manual",
        verificationStatus: "unverified",
        verificationNote: "",
        verifiedAt: null,
        rewardClaimed: false,
        activityType: null,
        targetDurationMinutes: null,
        trackedSeconds: 0,
        sortOrder: 0,
        createdAt: "2026-12-12T00:00:00Z",
        updatedAt: "2026-12-12T00:00:00Z",
      },
    ]);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:Morning Walk");
    const parsed = parseIcsEvents(ics);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("Morning Walk");
    expect(parsed[0].scheduledDate).toBe("2026-12-15");
    expect(parsed[0].startTime).toBe("07:30");
  });
});

describe("Auth, Privacy Isolation, Task History, Recurrence & Reminders", () => {
  it("handles full task lifecycle, history, series editing, isolation, and reminders", async () => {
    const pwHash = hashPassword("Seasona#2026");
    expect(verifyPassword("Seasona#2026", pwHash)).toBe(true);
    expect(verifyPassword("WrongPass!", pwHash)).toBe(false);

    const userA = await createUserAccount({
      email: "alice@taskora.test",
      fullName: "Alice",
      passwordHash: pwHash,
      authProvider: "email",
      timezone: "UTC",
    });

    const userB = await createUserAccount({
      email: "bob@taskora.test",
      fullName: "Bob",
      passwordHash: pwHash,
      authProvider: "email",
      timezone: "UTC",
    });

    const token = await createAuthToken(userA.id, userA.email, "verify_email", 30);
    const consumed = await consumeAuthToken(token, "verify_email");
    expect(consumed?.userId).toBe(userA.id);
    expect(await consumeAuthToken(token, "verify_email")).toBeNull();
    await markEmailVerified(userA.id);

    const sess = await createSessionRecord(userA.id, true);
    const loadedSessionUser = await getSessionUserByToken(sess.rawToken);
    expect(loadedSessionUser?.email).toBe("alice@taskora.test");
    expect(loadedSessionUser?.emailVerified).toBe(true);

    // Create a due task for User A
    const [taskA] = await createTaskWithRecurrence(userA.id, {
      title: "Pay electricity bill",
      scheduledDate: "2026-01-01",
      startTime: "08:00",
      timezone: "UTC",
      priority: "high",
      categoryName: "Family",
      reminderOffsetMinutes: 10,
    });

    // Privacy check: User B must not access or mutate User A's task
    expect(await listTasks(userB.id)).toHaveLength(0);
    expect(await getTaskById(userB.id, taskA.id)).toBeNull();
    expect(await updateTaskById(userB.id, taskA.id, { title: "Hacked" })).toBeNull();
    expect(await deleteTaskById(userB.id, taskA.id)).toBe(false);

    // Complete & undo completion
    const doneTask = await updateTaskById(userA.id, taskA.id, { status: "completed" });
    expect(doneTask?.status).toBe("completed");
    const undoneTask = await updateTaskById(userA.id, taskA.id, { status: "pending" });
    expect(undoneTask?.status).toBe("pending");

    // Reminder processing & deduplication
    const run1 = await processDueReminders({ userId: userA.id });
    expect(run1.deliveredNotifications).toBe(1);
    const run2 = await processDueReminders({ userId: userA.id });
    expect(run2.deliveredNotifications).toBe(0);
    expect(await listNotifications(userA.id)).toHaveLength(1);

    // Snooze 15m and reschedule -> check task history preserved
    const snoozed = await applyReminderAction(userA.id, taskA.id, "snooze_15");
    expect(snoozed.nextTriggerAt).toBeTruthy();

    const rescheduled = await applyReminderAction(userA.id, taskA.id, "reschedule", {
      scheduledDate: "2026-12-25",
      startTime: "10:30",
    });
    expect(rescheduled.task?.scheduledDate).toBe("2026-12-25");
    expect(rescheduled.task?.startTime).toBe("10:30");

    const history = await listTaskHistory(userA.id, taskA.id);
    expect(history.map((h) => h.action)).toEqual(
      expect.arrayContaining(["created", "completed", "reopened", "snoozed", "rescheduled"]),
    );

    // Recurring series creation, series edit, and series deletion
    const series = await createTaskWithRecurrence(userA.id, {
      title: "Study DSA",
      scheduledDate: "2026-12-14",
      startTime: "19:00",
      priority: "medium",
      categoryName: "Study",
      recurrence: {
        frequency: "daily",
        intervalValue: 1,
        daysOfWeek: [],
        dayOfMonth: null,
        monthOfYear: null,
        endDate: "2026-12-16",
        countLimit: null,
      },
    });
    expect(series).toHaveLength(3);
    await updateTaskById(userA.id, series[0].id, {
      title: "Study Algorithms",
      editScope: "entire_series",
    });
    expect((await getTaskById(userA.id, series[2].id))?.title).toBe("Study Algorithms");
    expect(await deleteTaskById(userA.id, series[0].id, "entire_series")).toBe(true);
    expect(await getTaskById(userA.id, series[2].id)).toBeNull();

    // Notes & account deletion cascade
    await createNote(userA.id, {
      noteDate: "2026-12-12",
      title: "Gratitude",
      content: "Calm day",
    });
    expect(await deleteUserAccount(userA.id)).toBe(true);
    expect(await getSessionUserByToken(sess.rawToken)).toBeNull();
    expect(await listTasks(userA.id)).toHaveLength(0);
  });

  it("calculates daily 1-task fire streak, freezes after a missed day, and unfreezes on ₹5 fine", async () => {
    const user = await createUserAccount({
      email: "streak@taskora.test",
      fullName: "Streak User",
      passwordHash: hashPassword("Seasona#2026"),
      authProvider: "email",
      timezone: "UTC",
    });

    const [d1] = await createTaskWithRecurrence(user.id, {
      title: "Day 1 task",
      scheduledDate: "2026-12-10",
      priority: "medium",
      categoryName: "Personal",
    });
    const [d2] = await createTaskWithRecurrence(user.id, {
      title: "Day 2 task",
      scheduledDate: "2026-12-11",
      priority: "medium",
      categoryName: "Personal",
    });
    await updateTaskById(user.id, d1.id, { status: "completed" });
    await updateTaskById(user.id, d2.id, { status: "completed" });

    // On Dec 12 (today in progress), streak is 2 and not frozen yet
    const onDec12 = await evaluateUserStreak(user.id, "UTC", new Date("2026-12-12T10:00:00Z"));
    expect(onDec12.currentStreak).toBe(2);
    expect(onDec12.isFrozen).toBe(false);

    // Miss Dec 12 (0 tasks completed) -> evaluated on Dec 13, streak freezes
    const onDec13 = await evaluateUserStreak(user.id, "UTC", new Date("2026-12-13T10:00:00Z"));
    expect(onDec13.currentStreak).toBe(2);
    expect(onDec13.isFrozen).toBe(true);
    expect(onDec13.frozenDate).toBe("2026-12-12");

    // Pay ₹5 fine to unfreeze
    const unfrozen = await unfreezeUserStreakWithFine(user.id, "UTC", {
      now: new Date("2026-12-13T10:00:00Z"),
    });
    expect(unfrozen.fine?.amountInr).toBe(5);
    expect(unfrozen.streak.isFrozen).toBe(false);
    expect(unfrozen.streak.currentStreak).toBe(2);
    expect(unfrozen.streak.totalFinesPaidInr).toBe(5);
    expect(await listStreakFines(user.id)).toHaveLength(1);

    // Complete 1 task on Dec 13 -> streak grows to 3
    const [d4] = await createTaskWithRecurrence(user.id, {
      title: "Day 4 task",
      scheduledDate: "2026-12-13",
      priority: "medium",
      categoryName: "Personal",
    });
    await updateTaskById(user.id, d4.id, { status: "completed" });
    const afterDone = await evaluateUserStreak(user.id, "UTC", new Date("2026-12-13T12:00:00Z"));
    expect(afterDone.currentStreak).toBe(3);
    expect(afterDone.isFrozen).toBe(false);

    // Reset streak to 0
    const reset = await resetUserStreak(user.id, "UTC", new Date("2026-12-13T12:00:00Z"));
    expect(reset.currentStreak).toBe(0);
    expect(reset.isFrozen).toBe(false);
  });

  it("enforces smart task verification, awards single-payout Gems, buys Streak Freeze, and auto-protects missed days", async () => {
    const user = await createUserAccount({
      email: "gems@tasker.test",
      fullName: "Gems Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      timezone: "UTC",
    });

    // Attachment-verified task blocks completion without attachment unless confirmed
    const [attTask] = await createTaskWithRecurrence(user.id, {
      title: "Submit Physics Lab",
      scheduledDate: "2026-12-10",
      priority: "high",
      categoryName: "Study",
      difficulty: "hard",
      verificationMethod: "attachment",
    });
    await expect(updateTaskById(user.id, attTask.id, { status: "completed" })).rejects.toThrow(
      TaskVerificationError,
    );

    // Providing attachment verifies and awards 3 Gems (hard = 3)
    const doneAtt = await updateTaskById(user.id, attTask.id, {
      status: "completed",
      attachmentName: "lab.pdf",
      attachmentUrl: "/api/attachments/lab.pdf",
    });
    expect(doneAtt?.verificationStatus).toBe("verified");
    expect((await getUserGems(user.id)).balance).toBe(3);

    // Reopening and completing again MUST NOT issue duplicate Gems
    await updateTaskById(user.id, attTask.id, { status: "pending" });
    await updateTaskById(user.id, attTask.id, { status: "completed", confirmCompletion: true });
    expect((await getUserGems(user.id)).balance).toBe(3);

    // Earn enough Gems (total 10+) to buy 1 Streak Freeze: 3 + 2 + 2 + 3 = 10
    const [t2] = await createTaskWithRecurrence(user.id, {
      title: "Medium coding",
      scheduledDate: "2026-12-11",
      priority: "medium",
      categoryName: "Study",
      difficulty: "medium",
    });
    const [t3] = await createTaskWithRecurrence(user.id, {
      title: "Medium review",
      scheduledDate: "2026-12-11",
      priority: "medium",
      categoryName: "Work",
      difficulty: "medium",
    });
    const [t4] = await createTaskWithRecurrence(user.id, {
      title: "Hard architecture",
      scheduledDate: "2026-12-11",
      priority: "urgent",
      categoryName: "Work",
      difficulty: "hard",
    });
    await updateTaskById(user.id, t2.id, { status: "completed" });
    await updateTaskById(user.id, t3.id, { status: "completed" });
    await updateTaskById(user.id, t4.id, { status: "completed" });
    expect((await getUserGems(user.id)).balance).toBe(10);

    const freezeBuy = await purchaseStreakFreezeWithGems(user.id);
    expect(freezeBuy.ok).toBe(true);
    expect(freezeBuy.gems.balance).toBe(0);
    expect(freezeBuy.streakFreezesOwned).toBe(1);
    expect(
      (await listGemTransactions(user.id)).some((tx) => tx.txType === "streak_freeze_purchase"),
    ).toBe(true);

    // Miss Dec 12 -> Streak Freeze auto-protects streak so it stays unfrozen on Dec 13!
    const protectedStreak = await evaluateUserStreak(user.id, "UTC", new Date("2026-12-13T10:00:00Z"));
    expect(protectedStreak.isFrozen).toBe(false);
    expect(protectedStreak.streakFreezesOwned).toBe(0);
    expect(protectedStreak.protectedDates).toContain("2026-12-12");
    expect(protectedStreak.currentStreak).toBe(2);
  });

  it("tracks digital activities with anti-idle guard, habits, social leaderboards, AI voice commands, and weekly reports", async () => {
    const alice = await createUserAccount({
      email: "alice.social@tasker.test",
      fullName: "Alice Planner",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      timezone: "UTC",
    });
    const bob = await createUserAccount({
      email: "bob.social@tasker.test",
      fullName: "Bob Coder",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      timezone: "UTC",
    });

    // Digital Activity Session with anti-idle unfocused guard
    const session = await createActivitySession(alice.id, {
      activityType: "coding",
      title: "Build TypeScript API",
      sourceAppLabel: "VS Code",
      targetMinutes: 15,
      verificationMode: "timer",
    });
    const unfocused = await updateActivitySession(alice.id, session.id, "heartbeat", {
      elapsedDeltaSeconds: 30,
      windowFocused: false,
    });
    expect(unfocused.session?.elapsedSeconds).toBe(0);

    const focused = await updateActivitySession(alice.id, session.id, "heartbeat", {
      elapsedDeltaSeconds: 15,
      windowFocused: true,
    });
    // Server clamps instant heartbeats to real wall-clock delta + 5s grace
    expect(focused.session?.elapsedSeconds).toBeGreaterThan(0);
    expect(focused.session?.elapsedSeconds).toBeLessThanOrEqual(5);

    const completedAct = await updateActivitySession(alice.id, session.id, "complete", {
      confirmCompletion: true,
    });
    expect(completedAct.gemsAwarded).toBe(1);
    expect((await getUserGems(alice.id)).balance).toBe(1);

    // Friend Group & Referral code without free referral score
    const bobRef = await ensureReferralCode(bob.id);
    const group = await createFriendGroup(alice.id, "Study Circle");
    const bobJoined = await joinFriendGroupByCode(bob.id, group.inviteCode);
    expect(bobJoined.group?.id).toBe(group.id);
    expect(bobRef.startsWith("TSK-")).toBe(true);

    const [bobTask] = await createTaskWithRecurrence(bob.id, {
      title: "Complete DSA set",
      scheduledDate: new Date().toISOString().slice(0, 10),
      priority: "high",
      categoryName: "Study",
      difficulty: "hard",
    });
    await updateTaskById(bob.id, bobTask.id, { status: "completed" });

    const leaderboard = await getGroupLeaderboard(alice.id, group.id, "weekly", "UTC");
    expect(leaderboard.entries).toHaveLength(2);
    expect(leaderboard.entries[0].userId).toBe(bob.id);
    expect(leaderboard.entries[0].gemsEarned).toBe(3);

    // Smart Habit Tracker & Reminder queueing
    const habit = await createHabit(alice.id, {
      title: "Read 20 pages",
      category: "reading",
      frequency: "daily",
      targetDaysPerWeek: 7,
      reminderTime: "00:01",
    });
    const queued = await queueIncompleteHabitReminders(alice.id, "UTC");
    expect(queued).toBe(1);
    const toggled = await toggleHabitCompletion(alice.id, habit.id, "UTC");
    expect(toggled.completed).toBe(true);
    expect((await listHabitsWithStats(alice.id, "UTC"))[0].currentStreak).toBe(1);

    // AI Voice Assistant commands
    const addCmd = await processAssistantCommand({
      userId: alice.id,
      fullName: "Alice Planner",
      timezone: "UTC",
      message: "Add a coding task for tomorrow",
    });
    expect(addCmd.intent).toBe("create_task");
    expect(addCmd.createdTask?.activityType).toBe("coding");

    const gemsCmd = await processAssistantCommand({
      userId: alice.id,
      fullName: "Alice Planner",
      timezone: "UTC",
      message: "How many Gems do I have?",
    });
    expect(gemsCmd.reply).toContain("1 Gem");

    const schedCmd = await processAssistantCommand({
      userId: alice.id,
      fullName: "Alice Planner",
      timezone: "UTC",
      message: "Create my schedule for tomorrow",
    });
    expect(schedCmd.intent).toBe("generate_schedule");
    expect(schedCmd.items && schedCmd.items.length > 0).toBe(true);

    // Weekly Productivity Report + Duplicate prevention
    const report = await computeWeeklyProductivityReport(bob.id, "UTC");
    expect(report.tasksCompleted).toBeGreaterThanOrEqual(1);
    const firstDispatch = await dispatchWeeklyReportForUser(bob.id);
    expect(firstDispatch.status).toBe("local_preview");
    const dupDispatch = await dispatchWeeklyReportForUser(bob.id);
    expect(dupDispatch.status).toBe("skipped_duplicate");
  });

  it("handles Google OAuth account creation, login without duplicates, account linking, and request origin", async () => {
    // 1. New Google user signup
    const googleUser = await findOrCreateGoogleUser({
      email: "google.new@tasker.test",
      fullName: "Google User",
      googleId: "google-sub-1001",
      avatarUrl: "https://example.com/avatar1.png",
      emailVerified: true,
    });
    expect(googleUser.authProvider).toBe("google");
    expect(googleUser.passwordHash).toBeNull();
    expect(googleUser.emailVerified).toBe(true);
    expect((await getAuthenticatedUserById(googleUser.id))?.profile.avatarUrl).toBe(
      "https://example.com/avatar1.png",
    );

    // 2. Subsequent login with same Google ID (even if name/avatar updated) reuses same user & preserves tasks
    const [task] = await createTaskWithRecurrence(googleUser.id, {
      title: "Google synced task",
      scheduledDate: "2026-12-13",
      priority: "medium",
      categoryName: "Work",
    });
    const sameUser = await findOrCreateGoogleUser({
      email: "google.new@tasker.test",
      fullName: "Google User Updated",
      googleId: "google-sub-1001",
      avatarUrl: "https://example.com/avatar2.png",
      emailVerified: true,
    });
    expect(sameUser.id).toBe(googleUser.id);
    expect(await listTasks(sameUser.id)).toHaveLength(1);
    expect((await listTasks(sameUser.id))[0].id).toBe(task.id);
    expect((await getAuthenticatedUserById(sameUser.id))?.profile.avatarUrl).toBe(
      "https://example.com/avatar2.png",
    );

    // 3. Account linking for an existing email/password account with same verified Google email
    const emailUser = await createUserAccount({
      email: "linked@tasker.test",
      fullName: "Email Account",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: false,
    });
    const linked = await findOrCreateGoogleUser({
      email: "linked@tasker.test",
      fullName: "Email Account",
      googleId: "google-sub-2002",
      avatarUrl: "https://example.com/linked.png",
      emailVerified: true,
    });
    expect(linked.id).toBe(emailUser.id);
    expect(linked.emailVerified).toBe(true);
    expect(linked.providerAccountId).toBe("google-sub-2002");

    // 4. Request origin detection for local and Vercel hosts
    const localReq = new Request("http://localhost:3000/api/auth/google");
    expect(getRequestOrigin(localReq)).toBe("http://localhost:3000");
    const vercelReq = new Request("http://internal/api/auth/google", {
      headers: {
        "x-forwarded-host": "tasker-app.vercel.app",
        "x-forwarded-proto": "https",
      },
    });
    expect(getRequestOrigin(vercelReq)).toBe("https://tasker-app.vercel.app");

    // 5. Signed single-use OAuth state creation, verification, and replay rejection
    const signedLoginState = createSignedOAuthState("login");
    expect(verifySignedOAuthState(signedLoginState)).toEqual({
      valid: true,
      fromPage: "login",
    });
    expect(verifySignedOAuthState(`${signedLoginState}tamper`).valid).toBe(false);

    await createOAuthStateRecord({
      state: signedLoginState,
      fromPage: "login",
      origin: "http://localhost:3000",
    });
    const firstConsume = await consumeOAuthStateRecord(signedLoginState);
    expect(firstConsume).toEqual({
      fromPage: "login",
      origin: "http://localhost:3000",
    });
    // Replay with identical state MUST be rejected
    expect(await consumeOAuthStateRecord(signedLoginState)).toBeNull();
  });

  it("handles 30-min password reset tokens, single-use consumption, session revocation, and branded reset email", async () => {
    const oldPw = "OldTasker#2026";
    const newPw = "NewTasker#2026!";
    const resetUser = await createUserAccount({
      email: "reset.flow@tasker.test",
      fullName: "Reset User",
      passwordHash: hashPassword(oldPw),
      authProvider: "email",
      emailVerified: true,
    });

    const activeSess = await createSessionRecord(resetUser.id, false, "test-agent");
    expect((await getSessionUserByToken(activeSess.rawToken))?.id).toBe(resetUser.id);

    // Generating a second reset token invalidates earlier unused reset tokens
    const firstTok = await createAuthToken(resetUser.id, resetUser.email, "reset_password", 30);
    const secondTok = await createAuthToken(resetUser.id, resetUser.email, "reset_password", 30);
    expect(await validateAuthToken(firstTok, "reset_password")).toBeNull();
    expect((await validateAuthToken(secondTok, "reset_password"))?.userId).toBe(resetUser.id);

    // Email template check
    const emailPayload = buildPasswordResetEmail(
      `https://tasker.example.com/reset-password?token=${encodeURIComponent(secondTok)}`,
    );
    expect(emailPayload.subject).toBe("Reset Your TASKER Password");
    expect(emailPayload.text).toContain("30 minutes");
    expect(emailPayload.html).toContain("RESET PASSWORD");

    // Consume second token, update password, revoke sessions, and prevent reuse
    const consumed = await consumeAuthToken(secondTok, "reset_password");
    expect(consumed?.userId).toBe(resetUser.id);
    expect(await consumeAuthToken(secondTok, "reset_password")).toBeNull();

    await updateUserPasswordHash(resetUser.id, hashPassword(newPw));
    await revokeAllUserSessions(resetUser.id);

    // Existing session revoked, old password rejected, new password accepted
    expect(await getSessionUserByToken(activeSess.rawToken)).toBeNull();
    const updatedUser = (await findUserById(resetUser.id))!;
    expect(verifyPassword(oldPw, updatedUser.passwordHash)).toBe(false);
    expect(verifyPassword(newPw, updatedUser.passwordHash)).toBe(true);
  });

  it("enforces user-isolated attachment storage and DB abstraction mode", async () => {
    expect(isPostgresMode()).toBe(false);
    expect(dbBool(true)).toBe(1);
    expect(dbBool(false)).toBe(0);

    const ownerId = `storage-owner-${Date.now()}`;
    const otherId = `storage-other-${Date.now()}`;
    const fileName = "proof.txt";
    await saveUserAttachment({
      userId: ownerId,
      storedName: fileName,
      buffer: Buffer.from("verified-proof"),
      contentType: "text/plain",
    });

    await saveUserAttachment({
      userId: otherId,
      storedName: "other-secret.txt",
      buffer: Buffer.from("other-private"),
      contentType: "text/plain",
    });

    const ownRead = await readUserAttachment({ userId: ownerId, fileName });
    expect(ownRead?.buffer.toString("utf8")).toBe("verified-proof");
    expect(await readUserAttachment({ userId: otherId, fileName })).toBeNull();
    expect(await readUserAttachment({ userId: ownerId, fileName: "other-secret.txt" })).toBeNull();
    expect(await readUserAttachment({ userId: ownerId, fileName: `../${otherId}/proof.txt` })).toBeNull();
    expect(await readUserAttachment({ userId: ownerId, fileName: "evil.exe" })).toBeNull();

    for (const idDir of [ownerId, otherId]) {
      const dir = path.join(process.cwd(), "data", "uploads", idDir);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("generates branded verification emails, invalidates prior tokens on resend, rejects expired/reused tokens", async () => {
    const verifyUser = await createUserAccount({
      email: "verify.flow@tasker.test",
      fullName: "Verify <Tester>",
      passwordHash: hashPassword("VerifyTasker#2026"),
      authProvider: "email",
      emailVerified: false,
    });
    expect(verifyUser.emailVerified).toBe(false);

    // Expired token is rejected cleanly
    const expiredTok = await createAuthToken(verifyUser.id, verifyUser.email, "verify_email", -1);
    expect(await validateAuthToken(expiredTok, "verify_email")).toBeNull();
    expect(await consumeAuthToken(expiredTok, "verify_email")).toBeNull();

    // Requesting a new verification token invalidates any older unused token
    const tok1 = await createAuthToken(verifyUser.id, verifyUser.email, "verify_email", 60 * 24);
    const tok2 = await createAuthToken(verifyUser.id, verifyUser.email, "verify_email", 60 * 24);
    expect(await validateAuthToken(tok1, "verify_email")).toBeNull();
    expect(await consumeAuthToken(tok1, "verify_email")).toBeNull();
    expect((await validateAuthToken(tok2, "verify_email"))?.userId).toBe(verifyUser.id);

    // Branded HTML & plain-text verification email template
    const verifyUrl = `https://task-remainder-puce.vercel.app/api/auth/verify-email?token=${encodeURIComponent(tok2)}`;
    const verifyEmail = buildEmailVerificationEmail(verifyUrl, "Verify <Tester>");
    expect(verifyEmail.subject).toBe("Verify Your TASKER Email Address");
    expect(verifyEmail.html).toContain("Verify My Email");
    expect(verifyEmail.html).toContain(verifyUrl);
    expect(verifyEmail.html).toContain("Verify &lt;Tester&gt;");
    expect(verifyEmail.text).toContain(verifyUrl);
    expect(verifyEmail.text).toContain("24 hours");

    // Valid token verifies once and rejects reuse
    const consumed = await consumeAuthToken(tok2, "verify_email");
    expect(consumed?.userId).toBe(verifyUser.id);
    await markEmailVerified(verifyUser.id);
    expect((await findUserById(verifyUser.id))?.emailVerified).toBe(true);
    expect(await consumeAuthToken(tok2, "verify_email")).toBeNull();
  });

  it("canonicalizes production request origin and validates forwarded same-origin requests", () => {
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;

    try {
      process.env.VERCEL_ENV = "production";
      process.env.NEXT_PUBLIC_APP_URL = "\uFEFFhttps://task-remainder-puce.vercel.app/\r\n";

      const aliasReq = new Request("https://task-remainder-gauravtuwars-projects.vercel.app/api/auth/google", {
        method: "POST",
        headers: {
          host: "internal.vercel.local",
          "x-forwarded-host": "task-remainder-gauravtuwars-projects.vercel.app",
          "x-forwarded-proto": "https",
          origin: "https://task-remainder-gauravtuwars-projects.vercel.app",
        },
      });
      expect(getCanonicalRequestOrigin(aliasReq)).toBe("https://task-remainder-puce.vercel.app");
      expect(verifySameOriginRequest(aliasReq)).toBe(true);

      const previewReq = new Request("https://task-remainder-preview.vercel.app/api/auth/login", {
        method: "POST",
        headers: {
          "x-forwarded-host": "task-remainder-preview.vercel.app",
          "x-forwarded-proto": "https",
          origin: "https://evil.example",
        },
      });
      process.env.VERCEL_ENV = "preview";
      expect(getCanonicalRequestOrigin(previewReq)).toBe("https://task-remainder-preview.vercel.app");
      expect(verifySameOriginRequest(previewReq)).toBe(false);
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    }
  });

  it("supports Vercel POSTGRES_URL fallback and sanitizes BOM/quotes cleanly", () => {
    const prevDb = process.env.DATABASE_URL;
    const prevPg = process.env.POSTGRES_URL;
    try {
      delete process.env.DATABASE_URL;
      process.env.POSTGRES_URL = '\uFEFF"postgresql://user:pass@db.example.com:5432/postgres"\r\n';
      expect(getDatabaseUrl()).toBe("postgresql://user:pass@db.example.com:5432/postgres");
      expect(
        sanitizePgConnectionString(
          "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true",
        ),
      ).toBe("postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres");
      expect(
        parsePostgresConnectionConfig(
          "postgresql://postgres.projref:My@Pass#1%21@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
        ),
      ).toEqual({
        user: "postgres.projref",
        password: "My@Pass#1!",
        host: "aws-0-ap-south-1.pooler.supabase.com",
        port: 6543,
        database: "postgres",
      });
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
      if (prevPg === undefined) delete process.env.POSTGRES_URL;
      else process.env.POSTGRES_URL = prevPg;
    }
  });

  it("BUG-01: taskUpdateSchema preserves omitted PATCH fields and creation defaults still apply", async () => {
    const createParsed = taskCreateSchema.parse({
      title: "Default Created Task",
      scheduledDate: "2026-12-19",
    });
    expect(createParsed.priority).toBe("medium");
    expect(createParsed.categoryName).toBe("Personal");
    expect(createParsed.difficulty).toBe("easy");

    const patchStatusOnly = taskUpdateSchema.parse({ status: "completed" });
    expect(patchStatusOnly.difficulty).toBeUndefined();
    expect(patchStatusOnly.priority).toBeUndefined();
    expect(patchStatusOnly.categoryName).toBeUndefined();
    expect(patchStatusOnly.description).toBeUndefined();
    expect(patchStatusOnly.notes).toBeUndefined();
    expect(patchStatusOnly.verificationMethod).toBeUndefined();

    const user = await createUserAccount({
      email: "bug01.patch@tasker.test",
      fullName: "Patch Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    const [hard] = await createTaskWithRecurrence(user.id, {
      title: "Hard Task",
      description: "Important specification",
      notes: "Detailed notes",
      scheduledDate: "2026-12-19",
      priority: "urgent",
      categoryName: "Work",
      difficulty: "hard",
      verificationMethod: "note",
      verificationNote: "Spec verified",
    });
    const [med] = await createTaskWithRecurrence(user.id, {
      title: "Medium Task",
      scheduledDate: "2026-12-19",
      priority: "high",
      categoryName: "Study",
      difficulty: "medium",
    });
    const [easy] = await createTaskWithRecurrence(user.id, {
      title: "Easy Task",
      scheduledDate: "2026-12-19",
      priority: "low",
      categoryName: "Personal",
      difficulty: "easy",
    });

    const updatedHard = await updateTaskById(user.id, hard.id, patchStatusOnly);
    expect(updatedHard?.difficulty).toBe("hard");
    expect(updatedHard?.priority).toBe("urgent");
    expect(updatedHard?.categoryName).toBe("Work");
    expect(updatedHard?.description).toBe("Important specification");
    expect(updatedHard?.notes).toBe("Detailed notes");

    await updateTaskById(user.id, med.id, taskUpdateSchema.parse({ status: "completed" }));
    await updateTaskById(user.id, easy.id, taskUpdateSchema.parse({ status: "completed" }));
    expect((await getUserGems(user.id)).balance).toBe(6);

    const renamedOnly = await updateTaskById(
      user.id,
      hard.id,
      taskUpdateSchema.parse({ title: "Hard Task Renamed" }),
    );
    expect(renamedOnly?.title).toBe("Hard Task Renamed");
    expect(renamedOnly?.difficulty).toBe("hard");
    expect(renamedOnly?.priority).toBe("urgent");
    expect(renamedOnly?.categoryName).toBe("Work");
  });

  it("BUG-04 & BUG-07: blocks instant activity Gem farming and enforces atomic concurrent Gem transactions", async () => {
    const user = await createUserAccount({
      email: "bug04.07@tasker.test",
      fullName: "Gem Safety Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    let totalActGems = 0;
    for (let i = 0; i < 6; i += 1) {
      const s = await createActivitySession(user.id, {
        activityType: "coding",
        title: `Instant Confirm ${i}`,
        targetMinutes: 15,
        verificationMode: "confirmation",
      });
      const res = await updateActivitySession(user.id, s.id, "complete", {
        confirmCompletion: true,
      });
      totalActGems += res.gemsAwarded;
    }
    expect(totalActGems).toBe(0);
    expect((await getUserGems(user.id)).balance).toBe(0);

    const dupResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        awardGemsIdempotent(user.id, {
          delta: 10,
          txType: "task_reward",
          sourceId: "concurrent-task-1",
          dedupeKey: "task_reward:concurrent-task-1",
          description: "Concurrent credit check",
        }),
      ),
    );
    expect(dupResults.filter((r) => r.awarded)).toHaveLength(1);
    expect((await getUserGems(user.id)).balance).toBe(10);

    const raceResults = await Promise.all([
      purchaseStreakFreezeWithGems(user.id),
      purchaseStreakFreezeWithGems(user.id),
      purchaseStreakFreezeWithGems(user.id),
    ]);
    expect(raceResults.filter((r) => r.ok)).toHaveLength(1);
    const finalGems = await getUserGems(user.id);
    expect(finalGems.balance).toBe(0);
    expect(finalGems.balance).toBeGreaterThanOrEqual(0);
  });

  it("BUG-06 & BUG-08: supports atomic Gems unfreeze and persistent shared rate limiting", async () => {
    const user = await createUserAccount({
      email: "bug06.08@tasker.test",
      fullName: "Rate Limit Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    const insufficientUnfreeze = await spendGemsForStreakUnfreeze(user.id, "2026-12-18");
    expect(insufficientUnfreeze.ok).toBe(false);
    expect((await getUserGems(user.id)).balance).toBe(0);

    await awardGemsIdempotent(user.id, {
      delta: 10,
      txType: "task_reward",
      sourceId: "unfreeze-seed",
      dedupeKey: "unfreeze-seed-tx",
      description: "Seed 10 Gems",
    });
    const paidUnfreeze = await spendGemsForStreakUnfreeze(user.id, "2026-12-18");
    expect(paidUnfreeze.ok).toBe(true);
    expect((await getUserGems(user.id)).balance).toBe(0);

    const key = `test-rl:${Date.now()}`;
    const r1 = await checkRateLimitPersistent(key, 2, 60_000);
    const r2 = await checkRateLimitPersistent(key, 2, 60_000);
    const r3 = await checkRateLimitPersistent(key, 2, 60_000);
    expect(r1.backend).toBe("database");
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);

    const memKey = `mem-rl:${Date.now()}`;
    expect(checkRateLimit(memKey, 1, 60_000).allowed).toBe(true);
    const blockedMem = checkRateLimit(memKey, 1, 60_000);
    expect(blockedMem.allowed).toBe(false);
    expect(blockedMem.backend).toBe("memory");
  });

  it("Phase 2 SEO & PWA: enforces noindex without robots.txt conflict, safe login redirects, valid manifest, and no API caching in SW", () => {
    const robotsCfg = robots();
    const rules = Array.isArray(robotsCfg.rules) ? robotsCfg.rules[0] : robotsCfg.rules;
    expect(rules.allow).toBe("/");
    expect(rules.disallow).toEqual(["/api/"]);
    for (const priv of PRIVATE_APP_ROUTES) {
      expect(rules.disallow).not.toContain(priv);
    }
    for (const authRoute of AUTH_UTILITY_ROUTES) {
      expect(rules.disallow).not.toContain(authRoute);
    }

    const sitemapEntries = sitemap();
    expect(sitemapEntries.map((e) => new URL(e.url).pathname)).toEqual([
      "/",
      "/privacy",
      "/terms",
    ]);

    expect(sanitizePostLoginRedirect("/dashboard")).toBe("/dashboard");
    expect(sanitizePostLoginRedirect("/tasks?filter=today")).toBe("/tasks?filter=today");
    expect(sanitizePostLoginRedirect("https://evil.com")).toBe("/dashboard");
    expect(sanitizePostLoginRedirect("//evil.com")).toBe("/dashboard");
    expect(sanitizePostLoginRedirect("/login")).toBe("/dashboard");

    const manifest = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "public", "manifest.json"), "utf8"),
    ) as {
      display: string;
      display_override?: string[];
      start_url: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
      screenshots: Array<{ src: string; form_factor: string }>;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.display_override).not.toContain("window-controls-overlay");
    expect(manifest.start_url.startsWith("/dashboard")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
    expect(manifest.screenshots.some((s) => s.form_factor === "wide")).toBe(true);
    expect(manifest.screenshots.some((s) => s.form_factor === "narrow")).toBe(true);

    for (const icon of manifest.icons) {
      expect(fs.existsSync(path.join(process.cwd(), "public", icon.src))).toBe(true);
    }
    for (const shot of manifest.screenshots) {
      expect(fs.existsSync(path.join(process.cwd(), "public", shot.src))).toBe(true);
    }

    const swSource = fs.readFileSync(path.join(process.cwd(), "public", "sw.js"), "utf8");
    expect(swSource).toContain('caches.match("/offline")');
    expect(swSource).toContain("CLEAR_USER_CACHE");
    expect(swSource).not.toContain('url.pathname.startsWith("/api/tasks")');
    expect(swSource).not.toContain('url.pathname.startsWith("/api/notifications")');
  });

  it("P0 Security & Persistence: fails closed without strong SESSION_SECRET or cloud storage in hosted production, validates VAPID, and schedules habit reminders via cron", async () => {
    const prevSecret = process.env.SESSION_SECRET;
    const prevVercel = process.env.VERCEL;
    const prevSupaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevSupaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevVapidPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const prevVapidPriv = process.env.VAPID_PRIVATE_KEY;
    const prevVapidSub = process.env.VAPID_SUBJECT;

    try {
      process.env.VERCEL = "1";
      process.env.SESSION_SECRET = "seasona-local-dev-secret-change-in-production-32bytes";
      expect(isSessionSecretConfigured()).toBe(false);
      expect(() => createSignedOAuthState("login")).toThrow(SessionSecretConfigError);

      process.env.SESSION_SECRET = "short-secret";
      expect(isSessionSecretConfigured()).toBe(false);
      expect(() => createSignedOAuthState("login")).toThrow(SessionSecretConfigError);

      process.env.SESSION_SECRET = "a".repeat(48);
      expect(isSessionSecretConfigured()).toBe(true);
      const validState = createSignedOAuthState("signup");
      expect(verifySignedOAuthState(validState)).toEqual({ valid: true, fromPage: "signup" });

      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      await expect(
        saveUserAttachment({
          userId: "serverless-u1",
          storedName: "proof.txt",
          buffer: Buffer.from("data"),
          contentType: "text/plain",
        }),
      ).rejects.toThrow(StorageConfigError);

      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "YOUR_PUBLIC_KEY";
      process.env.VAPID_PRIVATE_KEY = "YOUR_PRIVATE_KEY";
      process.env.VAPID_SUBJECT = "mailto:admin@tasker.app";
      expect(isWebPushConfigured()).toBe(false);

      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "B".repeat(44);
      process.env.VAPID_PRIVATE_KEY = "C".repeat(43);
      process.env.VAPID_SUBJECT = "invalid-subject";
      expect(isWebPushConfigured()).toBe(false);
      process.env.VAPID_SUBJECT = "mailto:admin@tasker.app";
      expect(isWebPushConfigured()).toBe(true);
    } finally {
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevSupaUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupaUrl;
      if (prevSupaKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupaKey;
      if (prevVapidPub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prevVapidPub;
      if (prevVapidPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prevVapidPriv;
      if (prevVapidSub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prevVapidSub;
    }

    // Habit reminders must fire automatically inside processDueReminders (cron) without GET /api/habits
    const cronUser = await createUserAccount({
      email: "cron.habit@tasker.test",
      fullName: "Cron Habit Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "Invalid/Zone_Fallback",
    });
    const habit = await createHabit(cronUser.id, {
      title: "Evening Journaling",
      category: "meditation",
      frequency: "daily",
      targetDaysPerWeek: 7,
      reminderTime: "00:01",
    });

    const cronRun1 = await processDueReminders({ userId: cronUser.id });
    expect(cronRun1.habitNotifications).toBe(1);
    const cronRun2 = await processDueReminders({ userId: cronUser.id });
    expect(cronRun2.habitNotifications).toBe(0);

    const notifs = await listNotifications(cronUser.id, 10);
    expect(notifs.some((n) => n.title.includes(habit.title))).toBe(true);
  });

  it("enforces max 4 active devices, 15-day absolute lifetime, 7-day inactivity timeout, and official branding assets", async () => {
    const t0 = new Date("2026-12-01T10:00:00.000Z");
    const user = await createUserAccount({
      email: "devices.owner@tasker.test",
      fullName: "Multi Device User",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "UTC",
    });

    // Preserve user data across session lifecycle tests
    const [existingTask] = await createTaskWithRecurrence(user.id, {
      title: "Preserve across devices",
      scheduledDate: "2026-12-01",
      priority: "medium",
      categoryName: "Work",
    });

    // TEST 1: Log in from 4 different devices -> all succeed
    const s1 = await createSessionRecord(user.id, true, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0", { now: t0 });
    const s2 = await createSessionRecord(user.id, true, "Mozilla/5.0 (Macintosh) Safari/605.1", { now: t0 });
    const s3 = await createSessionRecord(user.id, true, "Mozilla/5.0 (Android 14) Chrome/130.0", { now: t0 });
    const s4 = await createSessionRecord(user.id, true, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1", { now: t0 });

    expect(Date.parse(s1.expiresAt) - t0.getTime()).toBe(SESSION_ABSOLUTE_MAX_MS);
    const activeFour = await listUserActiveSessions(user.id, s1.rawToken, t0.getTime());
    expect(activeFour).toHaveLength(MAX_ACTIVE_DEVICES_PER_USER);
    expect(activeFour.filter((s) => s.isCurrent)).toHaveLength(1);

    // TEST 2: 5th device login is rejected with HTTP 403 error and never evicts devices 1..4
    await expect(
      createSessionRecord(user.id, true, "Mozilla/5.0 (Linux) Firefox/131.0", { now: t0 }),
    ).rejects.toThrowError(MAX_ACTIVE_DEVICES_MESSAGE);
    try {
      await createSessionRecord(user.id, true, "Mozilla/5.0 (Linux) Firefox/131.0", { now: t0 });
    } catch (err) {
      expect(err).toBeInstanceOf(MaxActiveDevicesError);
      expect((err as MaxActiveDevicesError).statusCode).toBe(403);
    }

    // All 4 original devices remain valid
    expect(await getSessionUserByToken(s1.rawToken, { now: t0 })).not.toBeNull();
    expect(await getSessionUserByToken(s2.rawToken, { now: t0 })).not.toBeNull();
    expect(await getSessionUserByToken(s3.rawToken, { now: t0 })).not.toBeNull();
    expect(await getSessionUserByToken(s4.rawToken, { now: t0 })).not.toBeNull();

    // TEST 3: Logout from one device frees slot without affecting remaining 3 devices
    await deleteSessionByToken(s2.rawToken);
    expect(await getSessionUserByToken(s2.rawToken, { now: t0 })).toBeNull();
    expect(await getSessionUserByToken(s1.rawToken, { now: t0 })).not.toBeNull();

    const s5 = await createSessionRecord(user.id, true, "Mozilla/5.0 (Linux) Firefox/131.0", { now: t0 });
    expect(await getSessionUserByToken(s5.rawToken, { now: t0 })).not.toBeNull();
    expect(await getSessionUserByToken(s3.rawToken, { now: t0 })).not.toBeNull();
    expect(await getSessionUserByToken(s4.rawToken, { now: t0 })).not.toBeNull();

    // TEST 4: Persistent cookie header attributes via attachSessionCookieToResponse
    const { NextResponse } = await import("next/server");
    const { attachSessionCookieToResponse } = await import("../src/lib/auth");
    const mockRes = NextResponse.json({ ok: true });
    attachSessionCookieToResponse(
      mockRes,
      s1.rawToken,
      s1.expiresAt,
      new Request("https://tasker.example/api/auth/login"),
    );
    const setCookieHeader = mockRes.headers.get("set-cookie") || "";
    expect(setCookieHeader).toContain("HttpOnly");
    expect(setCookieHeader.toLowerCase()).toContain("samesite=lax");
    expect(setCookieHeader).toContain("Secure");
    expect(setCookieHeader).toContain("Expires=");

    // TEST 6: 7-day inactivity timeout expires inactive sessions even if passive polls happened
    const tDay6 = new Date(t0.getTime() + 6 * 86_400_000);
    // Passive poll (`touchActivity: false`) MUST NOT extend inactivity timer for s3
    const passiveCheck = await inspectSessionByToken(s3.rawToken, {
      touchActivity: false,
      now: tDay6,
    });
    expect(passiveCheck.user).not.toBeNull();

    // TEST 7: Active usage (`touchActivity: true`) updates last_activity_at for s1 cleanly
    const activeCheck = await inspectSessionByToken(s1.rawToken, {
      touchActivity: true,
      now: tDay6,
    });
    expect(activeCheck.user).not.toBeNull();

    const tDay7Plus1s = new Date(t0.getTime() + SESSION_INACTIVITY_MAX_MS + 1000);
    // s3 had no meaningful activity for >7 days -> expired!
    const s3Expired = await inspectSessionByToken(s3.rawToken, {
      touchActivity: false,
      now: tDay7Plus1s,
    });
    expect(s3Expired.user).toBeNull();
    expect(s3Expired.expired).toBe(true);
    expect(s3Expired.expiredReason).toBe("inactivity");

    // TEST 7 continued: s1 was active at day 6, so at day 10 it stays logged in
    const tDay10 = new Date(t0.getTime() + 10 * 86_400_000);
    const s1Day10 = await inspectSessionByToken(s1.rawToken, {
      touchActivity: true,
      now: tDay10,
    });
    expect(s1Day10.user).not.toBeNull();

    // TEST 5 & 7: Even with activity at day 10, at day 15 + 1s it strictly expires (never extends > 15d)
    const tDay15Plus1s = new Date(t0.getTime() + SESSION_ABSOLUTE_MAX_MS + 1000);
    const s1ExpiredAbs = await inspectSessionByToken(s1.rawToken, {
      touchActivity: true,
      now: tDay15Plus1s,
    });
    expect(s1ExpiredAbs.user).toBeNull();
    expect(s1ExpiredAbs.expired).toBe(true);
    expect(s1ExpiredAbs.expiredReason).toBe("absolute");

    // TEST 8: Expired sessions do not count against the 4-device limit
    const freshSessions = await Promise.all([
      createSessionRecord(user.id, true, "Chrome/1", { now: tDay15Plus1s }),
      createSessionRecord(user.id, true, "Chrome/2", { now: tDay15Plus1s }),
      createSessionRecord(user.id, true, "Chrome/3", { now: tDay15Plus1s }),
      createSessionRecord(user.id, true, "Chrome/4", { now: tDay15Plus1s }),
    ]);
    expect(freshSessions).toHaveLength(4);

    // TEST 9: Google OAuth respects the same 4-device cap and concurrency lock
    const googleUser = await findOrCreateGoogleUser({
      email: user.email,
      fullName: "Multi Device User",
      googleId: "google-sub-12345",
      emailVerified: true,
    });
    await expect(
      createSessionRecord(googleUser.id, true, "GoogleOAuthDevice5", { now: tDay15Plus1s }),
    ).rejects.toThrowError(MaxActiveDevicesError);

    // Revoke by ID requires matching user ownership (IDOR-safe)
    const listed = await listUserActiveSessions(user.id, freshSessions[0].rawToken, tDay15Plus1s.getTime());
    expect(listed).toHaveLength(4);
    expect(await revokeUserSessionById("non-owner-id", listed[0].id)).toBe(false);
    expect(await revokeUserSessionById(user.id, listed[1].id)).toBe(true);

    // Concurrent burst of 3 logins when 3 exist: only 1 succeeds, 2 fail cleanly
    const burst = await Promise.allSettled([
      createSessionRecord(user.id, true, "Burst-A", { now: tDay15Plus1s }),
      createSessionRecord(user.id, true, "Burst-B", { now: tDay15Plus1s }),
      createSessionRecord(user.id, true, "Burst-C", { now: tDay15Plus1s }),
    ]);
    const fulfilledCount = burst.filter((r) => r.status === "fulfilled").length;
    const rejectedMaxCount = burst.filter(
      (r) => r.status === "rejected" && r.reason instanceof MaxActiveDevicesError,
    ).length;
    expect(fulfilledCount).toBe(1);
    expect(rejectedMaxCount).toBe(2);

    // TEST 10: Existing user task data remains completely intact
    const preservedTask = await getTaskById(user.id, existingTask.id);
    expect(preservedTask?.title).toBe("Preserve across devices");

    // Official Logo & PWA asset verification (no legacy clover SVG in SeasonaBrand)
    const rootDir = path.resolve(process.cwd());
    expect(fs.existsSync(path.join(rootDir, "public/logo.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/icons/icon-192.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/icons/icon-512.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/icons/apple-touch-icon.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "src/app/favicon.ico"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "src/app/icon.png"))).toBe(true);
    const brandTsx = fs.readFileSync(path.join(rootDir, "src/components/SeasonaBrand.tsx"), "utf8");
    expect(brandTsx).toContain('/logo.png');
    expect(brandTsx).not.toContain("#FFF4E0");
  });

  it("generates intelligent AI daily plans, detects conflicts, distinguishes durations, preserves tasks on regenerate, and isolates users", async () => {
    const {
      applyAcceptedDailyPlan,
      generateAndSaveDailyPlan,
      getSavedDailyPlan,
      PlannerValidationError,
      updateDailyPlanDraft,
    } = await import("../src/lib/db/planner-repo");
    const { dailyPlanGenerateSchema, dailyPlanPatchSchema } = await import("../src/lib/validation");

    const badWindow = dailyPlanGenerateSchema.safeParse({
      action: "generate",
      planDate: "2026-12-21",
      availableStartTime: "18:00",
      availableEndTime: "12:00",
    });
    expect(badWindow.success).toBe(false);

    const alice = await createUserAccount({
      email: "planner.alice@tasker.test",
      fullName: "Planner Alice",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "UTC",
    });
    const bob = await createUserAccount({
      email: "planner.bob@tasker.test",
      fullName: "Planner Bob",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "UTC",
    });

    const planDate = "2026-12-21";

    // 1. Empty task list
    const emptyPlan = await generateAndSaveDailyPlan(alice.id, {
      planDate,
      timezone: "UTC",
      availableStartTime: "09:00",
      availableEndTime: "12:00",
    });
    expect(emptyPlan.items).toHaveLength(0);
    expect(emptyPlan.recommendations.realisticTargetCount).toBe(0);
    expect(emptyPlan.progress.completionPct).toBe(0);

    // 2. Create mixed overdue, urgent, conflicting fixed-time, estimated, and overflow tasks
    const [overdueTask] = await createTaskWithRecurrence(alice.id, {
      title: "Submit tax paperwork",
      scheduledDate: "2026-12-19",
      priority: "urgent",
      categoryName: "Work",
      difficulty: "hard",
      notes: "Keep original note",
    });
    const [fixedA] = await createTaskWithRecurrence(alice.id, {
      title: "Client design sync",
      scheduledDate: planDate,
      startTime: "10:00",
      endTime: "11:00",
      priority: "high",
      categoryName: "Work",
      difficulty: "medium",
    });
    const [fixedConflictB] = await createTaskWithRecurrence(alice.id, {
      title: "Team standup overlap",
      scheduledDate: planDate,
      startTime: "10:30",
      endTime: "11:00",
      priority: "medium",
      categoryName: "Work",
      difficulty: "easy",
    });
    const [explicitDur] = await createTaskWithRecurrence(alice.id, {
      title: "Focused algorithm practice",
      scheduledDate: planDate,
      priority: "medium",
      categoryName: "Study",
      difficulty: "hard",
      targetDurationMinutes: 45,
    });
    const [lowOverflow] = await createTaskWithRecurrence(alice.id, {
      title: "Organize desktop folders",
      scheduledDate: planDate,
      priority: "low",
      categoryName: "Personal",
      difficulty: "medium",
    });

    // Generate plan with tight 180-minute availability window (09:00 - 12:00) -> detects conflict & postpones low-priority overflow
    const plan = await generateAndSaveDailyPlan(alice.id, {
      planDate,
      timezone: "UTC",
      availableStartTime: "09:00",
      availableEndTime: "12:00",
      now: new Date("2026-12-21T07:00:00Z"),
    });

    expect(plan.status).toBe("draft");
    expect(plan.conflicts.length).toBe(1);
    expect(plan.conflicts[0].overlapWindow).toContain("10:30");

    const taskItems = plan.items.filter((i) => i.kind === "task");
    const breakItems = plan.items.filter((i) => i.kind === "break");
    expect(taskItems.length).toBeGreaterThanOrEqual(3);
    expect(breakItems.length).toBeGreaterThanOrEqual(1);
    expect(plan.recommendations.startFirstTaskId).toBe(overdueTask.id);
    expect(plan.recommendations.urgentTaskIds).toContain(overdueTask.id);
    expect(plan.recommendations.urgentTaskIds).toContain(fixedA.id);

    // Duration source distinction
    const overduePlanItem = taskItems.find((i) => i.taskId === overdueTask.id)!;
    expect(overduePlanItem.durationSource).toBe("ai_estimated");
    expect(overduePlanItem.durationMinutes).toBe(60);
    expect(overduePlanItem.urgencyLevel).toBe("overdue");

    const fixedAPlanItem = taskItems.find((i) => i.taskId === fixedA.id)!;
    expect(fixedAPlanItem.durationSource).toBe("user_time_window");
    expect(fixedAPlanItem.durationMinutes).toBe(60);

    const explicitPlanItem = taskItems.find((i) => i.taskId === explicitDur.id);
    if (explicitPlanItem) {
      expect(explicitPlanItem.durationSource).toBe("user_provided");
      expect(explicitPlanItem.durationMinutes).toBe(45);
    }

    // Overflow low-priority task goes cleanly into postponeSuggestions (never silently modified yet!)
    expect(plan.postponeSuggestions.some((p) => p.taskId === lowOverflow.id)).toBe(true);
    expect((await getTaskById(alice.id, lowOverflow.id))?.scheduledDate).toBe(planDate);

    // 3. Regeneration preserves existing tasks without mutation or deletion
    const regenPlan = await generateAndSaveDailyPlan(alice.id, {
      planDate,
      timezone: "UTC",
      availableStartTime: "09:00",
      availableEndTime: "15:00",
      now: new Date("2026-12-21T07:00:00Z"),
    });
    expect(regenPlan.items.some((i) => i.taskId === fixedConflictB.id)).toBe(true);
    expect((await getTaskById(alice.id, overdueTask.id))?.scheduledDate).toBe("2026-12-19");

    // 4. Schema requires explicit confirmation before applying schedule changes
    const invalidApply = dailyPlanPatchSchema.safeParse({
      action: "apply_plan",
      planDate,
      confirmApply: false,
    });
    expect(invalidApply.success).toBe(false);

    // Rejecting invalid time window on draft edit
    await expect(
      updateDailyPlanDraft(alice.id, planDate, "UTC", {
        items: [
          {
            itemId: `task-${overdueTask.id}`,
            plannedStartTime: "14:00",
            plannedEndTime: "13:00",
            orderIndex: 0,
            accepted: true,
          },
        ],
      }),
    ).rejects.toThrow(PlannerValidationError);

    // 5. Reject one item, edit another item's time, then apply with confirmApply
    const rejectConflictItem = regenPlan.items.find((i) => i.taskId === fixedConflictB.id)!;
    const editedDraft = await updateDailyPlanDraft(alice.id, planDate, "UTC", {
      items: regenPlan.items.map((it, idx) =>
        it.itemId === `task-${overdueTask.id}`
          ? {
              itemId: it.itemId,
              plannedStartTime: "09:15",
              plannedEndTime: "10:15",
              orderIndex: idx,
              accepted: true,
            }
          : it.itemId === rejectConflictItem.itemId
            ? {
                itemId: it.itemId,
                plannedStartTime: it.plannedStartTime,
                plannedEndTime: it.plannedEndTime,
                orderIndex: idx,
                accepted: false,
              }
            : {
                itemId: it.itemId,
                plannedStartTime: it.plannedStartTime,
                plannedEndTime: it.plannedEndTime,
                orderIndex: idx,
                accepted: it.accepted,
              },
      ),
    });
    expect(editedDraft?.status).toBe("draft");

    const applied = await applyAcceptedDailyPlan(alice.id, planDate, "UTC");
    expect(applied?.plan.status).toBe("accepted");

    // Accepted overdue task received updated schedule while preserving priority, difficulty & notes
    const afterOverdue = await getTaskById(alice.id, overdueTask.id);
    expect(afterOverdue?.scheduledDate).toBe(planDate);
    expect(afterOverdue?.startTime).toBe("09:15");
    expect(afterOverdue?.endTime).toBe("10:15");
    expect(afterOverdue?.priority).toBe("urgent");
    expect(afterOverdue?.notes).toBe("Keep original note");

    // Rejected conflicting task remained untouched at its original 10:30-11:00 slot
    const afterRejected = await getTaskById(alice.id, fixedConflictB.id);
    expect(afterRejected?.startTime).toBe("10:30");
    expect(afterRejected?.endTime).toBe("11:00");

    // 6. Completing an accepted task updates live plan progress immediately
    await updateTaskById(alice.id, overdueTask.id, { status: "completed" });
    const progressPlan = await getSavedDailyPlan(alice.id, planDate, "UTC");
    expect(progressPlan?.progress.completedPlannedCount).toBe(1);
    expect((progressPlan?.progress.completionPct || 0) > 0).toBe(true);

    // 7. Strict multi-user data isolation
    expect(await getSavedDailyPlan(bob.id, planDate, "UTC")).toBeNull();
    expect(
      await updateDailyPlanDraft(bob.id, planDate, "UTC", { items: [] }),
    ).toBeNull();
    expect(await applyAcceptedDailyPlan(bob.id, planDate, "UTC")).toBeNull();
  });

  it("manages alarms, timezone/custom repeats, snooze/dismiss sync, task links, duplicate prevention, and ringtone assets", async () => {
    const {
      applyAlarmAction,
      createAlarm,
      deleteAlarmById,
      getAlarmById,
      listUserAlarms,
      processDueAlarms,
      updateAlarmById,
    } = await import("../src/lib/db/alarms-repo");
    const {
      computeNextAlarmTriggerAt,
      format12HourParts,
      to24HourTime,
    } = await import("../src/lib/alarms");
    const { alarmCreateSchema } = await import("../src/lib/validation");

    // 1. AM/PM conversion helpers & custom validation
    expect(to24HourTime(7, 30, "AM")).toBe("07:30");
    expect(to24HourTime(12, 15, "AM")).toBe("00:15");
    expect(to24HourTime(12, 45, "PM")).toBe("12:45");
    expect(to24HourTime(9, 5, "PM")).toBe("21:05");
    expect(format12HourParts("21:05").display).toBe("09:05 PM");

    const badCustom = alarmCreateSchema.safeParse({
      title: "Bad Custom Alarm",
      alarmTime: "07:00",
      repeatType: "custom",
      repeatDays: [],
    });
    expect(badCustom.success).toBe(false);

    // 2. Timezone & custom weekday scheduling
    // 2026-12-20 is a Sunday (day 0). Monday (1) next occurrence in Asia/Kolkata:
    const nextMonUtc = computeNextAlarmTriggerAt({
      alarmTime: "07:00",
      alarmDate: null,
      repeatType: "custom",
      repeatDays: [1, 3, 5], // Mon, Wed, Fri
      timezone: "Asia/Kolkata",
      afterDate: new Date("2026-12-20T05:00:00.000Z"),
    });
    expect(nextMonUtc).toBe("2026-12-21T01:30:00.000Z"); // 07:00 IST = 01:30 UTC

    const alice = await createUserAccount({
      email: "alarm.alice@tasker.test",
      fullName: "Alarm Alice",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "UTC",
    });
    const bob = await createUserAccount({
      email: "alarm.bob@tasker.test",
      fullName: "Alarm Bob",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "UTC",
    });

    const [aliceTask] = await createTaskWithRecurrence(alice.id, {
      title: "Morning Mobility Drill",
      scheduledDate: "2026-12-21",
      priority: "high",
      categoryName: "Exercise",
    });
    const [bobTask] = await createTaskWithRecurrence(bob.id, {
      title: "Bob Private Task",
      scheduledDate: "2026-12-21",
      priority: "low",
      categoryName: "Personal",
    });

    const tCreate = new Date("2026-12-20T06:00:00.000Z");

    // 3. Task-linked one-time alarm ignores cross-user task IDs
    const crossTaskAlarm = await createAlarm(alice.id, {
      title: "Ignore Bob Task Link",
      alarmTime: "07:00",
      alarmDate: "2026-12-20",
      repeatType: "once",
      associatedTaskId: bobTask.id,
      isEnabled: false,
      now: tCreate,
    });
    expect(crossTaskAlarm.associatedTaskId).toBeNull();

    const oneTime = await createAlarm(alice.id, {
      title: "Wake Up For Mobility",
      description: "Rooster morning alert",
      alarmTime: "07:00",
      alarmDate: "2026-12-20",
      repeatType: "once",
      ringtone: "default",
      vibrationEnabled: true,
      associatedTaskId: aliceTask.id,
      now: tCreate,
    });
    expect(oneTime.isEnabled).toBe(true);
    expect(oneTime.associatedTaskId).toBe(aliceTask.id);
    expect(oneTime.nextTriggerAt).toBe("2026-12-20T07:00:00.000Z");

    // Daily repeating alarm
    const daily = await createAlarm(alice.id, {
      title: "Daily Review Bell",
      alarmTime: "20:00",
      repeatType: "daily",
      ringtone: "rooster-morning",
      now: tCreate,
    });
    expect(daily.nextTriggerAt).toBe("2026-12-20T20:00:00.000Z");

    // Edit & disable/enable toggle
    const edited = await updateAlarmById(alice.id, daily.id, {
      title: "Daily Deep Breath Bell",
      alarmTime: "20:30",
      now: tCreate,
    });
    expect(edited?.title).toBe("Daily Deep Breath Bell");
    expect(edited?.nextTriggerAt).toBe("2026-12-20T20:30:00.000Z");

    // 4. Cron / due alarm processing prevents duplicate fires
    const tRing = new Date("2026-12-20T07:00:05.000Z");
    const firstDue = await processDueAlarms(tRing, alice.id);
    expect(firstDue).toHaveLength(1);
    expect(firstDue[0].alarm.id).toBe(oneTime.id);
    expect(firstDue[0].alarm.activeState).toBe("ringing");

    const duplicateDue = await processDueAlarms(tRing, alice.id);
    expect(duplicateDue).toHaveLength(0);

    // 5. Snooze 5 minutes -> sets snoozedUntil and stops duplicate firing on other devices
    const occKey = firstDue[0].alarm.lastFiredOccurrenceKey!;
    const snoozed = await applyAlarmAction(alice.id, oneTime.id, "snooze_5", {
      occurrenceKey: occKey,
      now: tRing,
    });
    expect(snoozed?.activeState).toBe("snoozed");
    expect(snoozed?.snoozedUntil).toBe("2026-12-20T07:05:05.000Z");

    // After 5m snooze expires, alarm fires cleanly again
    const tSnoozeFire = new Date("2026-12-20T07:05:06.000Z");
    const dueAfterSnooze = await processDueAlarms(tSnoozeFire, alice.id);
    expect(dueAfterSnooze).toHaveLength(1);

    // 6. Dismiss one-time alarm -> disables one-time alarm AND leaves linked task untouched (pending)
    const dismissed = await applyAlarmAction(alice.id, oneTime.id, "dismiss", {
      occurrenceKey: dueAfterSnooze[0].alarm.lastFiredOccurrenceKey!,
      now: tSnoozeFire,
    });
    expect(dismissed?.activeState).toBe("dismissed");
    expect(dismissed?.isEnabled).toBe(false);
    expect((await getTaskById(alice.id, aliceTask.id))?.status).toBe("pending");

    // Repeating alarm stays enabled and schedules next day after dismiss
    const dailyRingTime = new Date("2026-12-20T20:30:05.000Z");
    await processDueAlarms(dailyRingTime, alice.id);
    const dismissedDaily = await applyAlarmAction(alice.id, daily.id, "dismiss", {
      now: dailyRingTime,
    });
    expect(dismissedDaily?.isEnabled).toBe(true);
    expect(dismissedDaily?.activeState).toBe("idle");
    expect(dismissedDaily?.nextTriggerAt).toBe("2026-12-21T20:30:00.000Z");

    // 7. Strict multi-user isolation
    expect(await listUserAlarms(bob.id)).toHaveLength(0);
    expect(await getAlarmById(bob.id, daily.id)).toBeNull();
    expect(await updateAlarmById(bob.id, daily.id, { title: "Hijack" })).toBeNull();
    expect(await applyAlarmAction(bob.id, daily.id, "dismiss")).toBeNull();
    expect(await deleteAlarmById(bob.id, daily.id)).toBe(false);
    expect(await deleteAlarmById(alice.id, crossTaskAlarm.id)).toBe(true);

    // 8. Built-in ringtone WAV files exist cleanly
    const rootDir = path.resolve(process.cwd());
    for (const wav of [
      "bell-tower.wav",
      "rooster-morning.wav",
      "crystal-chime.wav",
      "gentle-breeze.wav",
    ]) {
      expect(fs.existsSync(path.join(rootDir, "public/sounds", wav))).toBe(true);
    }
  });

  it("reads uploaded alarm audio formats with user isolation, never falls back to default on missing custom audio, and persists per-alarm URLs across snooze", async () => {
    const {
      applyAlarmAction,
      createAlarm,
      getAlarmById,
      processDueAlarms,
    } = await import("../src/lib/db/alarms-repo");
    const { alarmCreateSchema } = await import("../src/lib/validation");
    const { resolveRingtoneUrl, alarmAudioPlayer } = await import("../src/lib/alarm-audio");

    // 1. All supported uploaded alarm audio formats must be readable by owner & isolated from other users
    const ownerId = `audio-owner-${Date.now()}`;
    const otherId = `audio-other-${Date.now()}`;
    const formats: Array<[string, string]> = [
      ["ringtone-a.mp3", "audio/mpeg"],
      ["ringtone-b.wav", "audio/wav"],
      ["ringtone-c.m4a", "audio/mp4"],
      ["ringtone-d.aac", "audio/aac"],
      ["ringtone-e.ogg", "audio/ogg"],
    ];

    try {
      for (const [fname, expectedMime] of formats) {
        const bytes = Buffer.from(`fake-audio-${fname}`);
        await saveUserAttachment({
          userId: ownerId,
          storedName: fname,
          buffer: bytes,
          contentType: expectedMime,
        });

        const read = await readUserAttachment({ userId: ownerId, fileName: fname });
        expect(read).not.toBeNull();
        expect(read?.contentType).toBe(expectedMime);
        expect(read?.buffer.toString("utf8")).toBe(`fake-audio-${fname}`);
        expect(await readUserAttachment({ userId: otherId, fileName: fname })).toBeNull();
      }
    } finally {
      const dir = path.join(process.cwd(), "data", "uploads", ownerId);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    // 2. Custom ringtone resolution & validation must NEVER silently substitute bell-tower.wav
    expect(resolveRingtoneUrl("custom", null)).toBeNull();
    expect(resolveRingtoneUrl("custom", "javascript:alert(1)")).toBeNull();
    expect(resolveRingtoneUrl("custom", "/api/attachments/ringtone-a.mp3")).toBe(
      "/api/attachments/ringtone-a.mp3",
    );

    const missingUrlCreate = alarmCreateSchema.safeParse({
      title: "Invalid Custom",
      alarmTime: "07:00",
      repeatType: "daily",
      ringtone: "custom",
    });
    expect(missingUrlCreate.success).toBe(false);

    const origWindow = (globalThis as { window?: unknown }).window;
    const origAudio = (globalThis as { Audio?: unknown }).Audio;
    const origFetch = globalThis.fetch;

    try {
      const createdAudios: Array<{
        src: string;
        loop: boolean;
        paused: boolean;
        onended: (() => void) | null;
        onerror: (() => void) | null;
        play: () => Promise<void>;
        pause: () => void;
        removeAttribute: (name: string) => void;
        load: () => void;
      }> = [];

      let nextPlayMode: "ok" | "autoplay" | "not_found" = "ok";
      (globalThis as { window?: unknown }).window = {};
      (globalThis as { Audio?: unknown }).Audio = class MockAudio {
        src = "";
        loop = false;
        volume = 1;
        preload = "auto";
        currentTime = 0;
        paused = true;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() {
          createdAudios.push(this);
        }
        async play() {
          if (nextPlayMode === "autoplay") {
            const err = new Error("Autoplay blocked");
            err.name = "NotAllowedError";
            throw err;
          }
          if (nextPlayMode === "not_found") {
            const err = new Error("Failed to load because no supported source was found.");
            err.name = "NotSupportedError";
            throw err;
          }
          this.paused = false;
        }
        pause() {
          this.paused = true;
        }
        removeAttribute(name: string) {
          if (name === "src") this.src = "";
        }
        load() {}
      };
      globalThis.fetch = (async () =>
        new Response(null, { status: 404 })) as typeof fetch;

      // 2a. Missing custom URL -> no default fallback
      const missingUrlPlay = await alarmAudioPlayer.play({
        ringtone: "custom",
        customRingtoneUrl: null,
      });
      expect(missingUrlPlay.playing).toBe(false);
      expect(missingUrlPlay.usingFallback).toBe(false);
      expect(missingUrlPlay.errorMessage).toContain("No custom audio file");

      // 2b. HTTP 404 custom audio -> reports error cleanly, NEVER plays /sounds/bell-tower.wav
      nextPlayMode = "not_found";
      const missingRemotePlay = await alarmAudioPlayer.play({
        ringtone: "custom",
        customRingtoneUrl: "/api/attachments/ringtone-missing.mp3",
      });
      expect(missingRemotePlay.playing).toBe(false);
      expect(missingRemotePlay.usingFallback).toBe(false);
      expect(missingRemotePlay.errorMessage).toContain("could not be found");
      expect(createdAudios.some((a) => a.src.includes("bell-tower.wav"))).toBe(false);

      // 2c. Browser autoplay block -> reports blockedByAutoplay cleanly
      nextPlayMode = "autoplay";
      const blockedPlay = await alarmAudioPlayer.play({
        ringtone: "custom",
        customRingtoneUrl: "/api/attachments/ringtone-a.mp3",
      });
      expect(blockedPlay.playing).toBe(false);
      expect(blockedPlay.blockedByAutoplay).toBe(true);

      // 2d. Valid uploaded custom audio -> plays exact custom URL & stop() cleans up
      nextPlayMode = "ok";
      const validPlay = await alarmAudioPlayer.play({
        ringtone: "custom",
        customRingtoneUrl: "/api/attachments/ringtone-a.mp3",
        loop: true,
      });
      expect(validPlay.playing).toBe(true);
      expect(validPlay.usingFallback).toBe(false);
      expect(createdAudios[createdAudios.length - 1]?.src).toBe("/api/attachments/ringtone-a.mp3");
      alarmAudioPlayer.stop();
      expect(createdAudios[createdAudios.length - 1]?.paused).toBe(true);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
      (globalThis as { Audio?: unknown }).Audio = origAudio;
      globalThis.fetch = origFetch;
    }

    // 3. Two alarms with distinct uploaded audio tracks persist independently across snooze & re-trigger
    const audioUser = await createUserAccount({
      email: "custom.audio@tasker.test",
      fullName: "Audio Tester",
      passwordHash: hashPassword("TaskerAudio#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    const tBase = new Date("2026-12-20T09:00:00.000Z");
    const alarm1 = await createAlarm(audioUser.id, {
      title: "Morning Custom MP3",
      alarmTime: "09:05",
      alarmDate: "2026-12-20",
      timezone: "UTC",
      repeatType: "once",
      ringtone: "custom",
      customRingtoneUrl: "/api/attachments/ringtone-a.mp3",
      customRingtoneName: "song-a.mp3",
      now: tBase,
    });
    const alarm2 = await createAlarm(audioUser.id, {
      title: "Evening Custom WAV",
      alarmTime: "09:10",
      alarmDate: "2026-12-20",
      timezone: "UTC",
      repeatType: "once",
      ringtone: "custom",
      customRingtoneUrl: "/api/attachments/ringtone-b.wav",
      customRingtoneName: "chime-b.wav",
      now: tBase,
    });

    expect((await getAlarmById(audioUser.id, alarm1.id))?.customRingtoneUrl).toBe(
      "/api/attachments/ringtone-a.mp3",
    );
    expect((await getAlarmById(audioUser.id, alarm2.id))?.customRingtoneUrl).toBe(
      "/api/attachments/ringtone-b.wav",
    );

    const due1 = await processDueAlarms(new Date("2026-12-20T09:05:10.000Z"), audioUser.id);
    expect(due1[0].alarm.customRingtoneUrl).toBe("/api/attachments/ringtone-a.mp3");

    const snoozed1 = await applyAlarmAction(audioUser.id, alarm1.id, "snooze_5", {
      occurrenceKey: due1[0].alarm.lastFiredOccurrenceKey!,
      now: new Date("2026-12-20T09:05:20.000Z"),
    });
    expect(snoozed1?.customRingtoneUrl).toBe("/api/attachments/ringtone-a.mp3");

    const reTriggered1 = await processDueAlarms(
      new Date("2026-12-20T09:10:25.000Z"),
      audioUser.id,
    );
    const alarm1DueAgain = reTriggered1.find((d) => d.alarm.id === alarm1.id);
    const alarm2Due = reTriggered1.find((d) => d.alarm.id === alarm2.id);
    expect(alarm1DueAgain?.alarm.customRingtoneUrl).toBe("/api/attachments/ringtone-a.mp3");
    expect(alarm2Due?.alarm.customRingtoneUrl).toBe("/api/attachments/ringtone-b.wav");
  });

  it("supports English, Hindi, and Marathi app language selection, DB persistence, sync, and formatting", async () => {
    // 1. Dictionary key parity & Devanagari Unicode support across en, hi, mr
    expect(LANGUAGE_OPTIONS.map((o) => o.id)).toEqual(["en", "hi", "mr"]);
    expect(getLocaleTag("en")).toBe("en-US");
    expect(getLocaleTag("hi")).toBe("hi-IN");
    expect(getLocaleTag("mr")).toBe("mr-IN");
    expect(normalizeAppLanguage("unknown")).toBe("en");

    const enDict = getDictionary("en");
    const hiDict = getDictionary("hi");
    const mrDict = getDictionary("mr");

    const sectionNames = Object.keys(enDict) as Array<keyof typeof enDict>;
    expect(Object.keys(hiDict).sort()).toEqual([...sectionNames].sort());
    expect(Object.keys(mrDict).sort()).toEqual([...sectionNames].sort());

    for (const sec of sectionNames) {
      const enKeys = Object.keys(enDict[sec]).sort();
      expect(Object.keys(hiDict[sec]).sort()).toEqual(enKeys);
      expect(Object.keys(mrDict[sec]).sort()).toEqual(enKeys);
    }

    expect(translate("hi", "settings.languageSectionTitle")).toBe("ऐप की भाषा (App Language)");
    expect(translate("mr", "settings.languageSectionTitle")).toBe("अ‍ॅपची भाषा (App Language)");

    // 2. Preserve user-created custom content while translating system categories & priorities
    expect(translateCategoryName("hi", "Personal")).toBe(hiDict.categories.Personal);
    expect(translateCategoryName("mr", "Personal")).toBe(mrDict.categories.Personal);
    expect(translateCategoryName("hi", "Custom Research Notes")).toBe("Custom Research Notes");
    expect(translatePriorityLabel("mr", "urgent")).toBe(mrDict.priorities.urgent);

    // 3. Date & number formatting across locales
    expect(formatLocalizedNumber("en", 1250)).toBeTruthy();
    expect(formatLocalizedNumber("hi", 1250)).toBeTruthy();
    expect(formatLocalizedNumber("mr", 1250)).toBeTruthy();
    expect(formatLocalizedDate("hi", "2026-12-20", { dateStyle: "medium" })).toBeTruthy();
    expect(formatLocalizedDate("mr", "2026-12-20", { dateStyle: "medium" })).toBeTruthy();

    // 4. Schema validation accepts en/hi/mr and rejects invalid codes
    expect(preferencesUpdateSchema.parse({ language: "hi" }).language).toBe("hi");
    expect(preferencesUpdateSchema.parse({ language: "mr" }).language).toBe("mr");
    expect(preferencesUpdateSchema.safeParse({ language: "fr" }).success).toBe(false);

    // 5. New users default to English ("en"), then persist across logout/login & second-device session
    const langUser = await createUserAccount({
      email: "language.tester@tasker.test",
      fullName: "Language Tester",
      passwordHash: hashPassword("LangTest#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    const initialHydrated = await getAuthenticatedUserById(langUser.id);
    expect(initialHydrated?.preferences.language).toBe("en");

    await updatePreferences(langUser.id, { language: "hi" });
    const afterHi = await getAuthenticatedUserById(langUser.id);
    expect(afterHi?.preferences.language).toBe("hi");

    // Simulate second-device session reading synced preference
    const secondDeviceSession = await createSessionRecord(langUser.id, true, "Second Device");
    const deviceHydrated = await getSessionUserByToken(secondDeviceSession.rawToken);
    expect(deviceHydrated?.preferences.language).toBe("hi");

    await updatePreferences(langUser.id, { language: "mr" });
    const reloadedAfterLogin = await getAuthenticatedUserById(langUser.id);
    expect(reloadedAfterLogin?.preferences.language).toBe("mr");
  });

  it("Security Audit Regressions: blocks unverified Google pre-hijack, revokes sibling sessions, rejects unsafe URIs/magic bytes/CSRF, and fails closed on hosted email", async () => {
    // 1. Pre-hijack mitigation: attacker creates unverified account with password; real owner later signs in via Google
    const victimEmail = "prehijack.victim@tasker.test";
    const attacker = await createUserAccount({
      email: victimEmail,
      fullName: "Attacker PreSignup",
      passwordHash: hashPassword("AttackerPass#2026"),
      authProvider: "email",
      emailVerified: false,
    });
    const staleToken = await createAuthToken(attacker.id, victimEmail, "verify_email", 60);
    const staleSess = await createSessionRecord(attacker.id, false, "Attacker UA");

    const googleClaimed = await findOrCreateGoogleUser({
      email: victimEmail,
      fullName: "Real Victim",
      googleId: "google-sub-victim-999",
      emailVerified: true,
    });
    expect(googleClaimed.id).toBe(attacker.id);
    expect(googleClaimed.emailVerified).toBe(true);
    expect(googleClaimed.passwordHash).toBeNull();
    expect(verifyPassword("AttackerPass#2026", googleClaimed.passwordHash)).toBe(false);
    expect(await getSessionUserByToken(staleSess.rawToken)).toBeNull();
    expect(await consumeAuthToken(staleToken, "verify_email")).toBeNull();

    // 2. Sibling session revocation keeps current device active and terminates others
    const s1 = await createSessionRecord(googleClaimed.id, true, "Device 1");
    const s2 = await createSessionRecord(googleClaimed.id, true, "Device 2");
    await revokeOtherUserSessions(googleClaimed.id, s1.rawToken);
    expect(await getSessionUserByToken(s1.rawToken)).not.toBeNull();
    expect(await getSessionUserByToken(s2.rawToken)).toBeNull();

    // 3. Signed Google Calendar OAuth state validation
    const calState = createSignedCalendarState(googleClaimed.id);
    expect(verifySignedCalendarState(calState.cookiePayload, calState.state)).toBe(
      googleClaimed.id,
    );
    expect(verifySignedCalendarState(calState.cookiePayload, "tampered-state")).toBeNull();
    expect(verifySignedCalendarState("tampered.cookie.sig", calState.state)).toBeNull();

    // 4. CSRF Same-Origin checks (Origin, Referer, Sec-Fetch-Site)
    const crossSiteReq = new Request("https://tasker.example/api/tasks", {
      method: "POST",
      headers: { host: "tasker.example", "sec-fetch-site": "cross-site" },
    });
    expect(verifySameOriginRequest(crossSiteReq)).toBe(false);

    const badRefererReq = new Request("https://tasker.example/api/tasks", {
      method: "POST",
      headers: { host: "tasker.example", referer: "https://evil.example/form" },
    });
    expect(verifySameOriginRequest(badRefererReq)).toBe(false);

    // 5. Client IP extraction prioritizes platform-verified headers over X-Forwarded-For
    const spoofedReq = new Request("https://tasker.example/api/auth/login", {
      method: "POST",
      headers: {
        "x-forwarded-for": "198.51.100.77",
        "x-vercel-forwarded-for": "203.0.113.9",
      },
    });
    expect(getClientIp(spoofedReq)).toBe("203.0.113.9");

    // 6. URI scheme allowlisting prevents javascript:/data: XSS links in tasks, alarms, and profiles
    expect(
      taskCreateSchema.safeParse({
        title: "Safe attachment",
        scheduledDate: "2026-12-21",
        attachmentUrl: "/api/attachments/file-123.png",
      }).success,
    ).toBe(true);
    expect(
      taskCreateSchema.safeParse({
        title: "Evil attachment",
        scheduledDate: "2026-12-21",
        attachmentUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      alarmCreateSchema.safeParse({
        title: "Evil ringtone",
        alarmTime: "07:00",
        ringtone: "custom",
        customRingtoneUrl: "data:text/html,<script>alert(1)</script>",
      }).success,
    ).toBe(false);
    expect(
      profileUpdateSchema.safeParse({
        avatarUrl: "javascript:alert(document.cookie)",
      }).success,
    ).toBe(false);

    // 7. Magic-byte file validation stops renamed scripts/HTML disguised as images, PDFs, or audio
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fakeScript = Buffer.from("<script>alert(1)</script>");
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj");
    const validId3 = Buffer.from("ID3\x03\x00");
    expect(isValidUploadedFileContent(".png", validPng)).toBe(true);
    expect(isValidUploadedFileContent(".png", fakeScript)).toBe(false);
    expect(isValidUploadedFileContent(".pdf", validPdf)).toBe(true);
    expect(isValidUploadedFileContent(".pdf", fakeScript)).toBe(false);
    expect(isValidUploadedFileContent(".mp3", validId3)).toBe(true);
    expect(isValidUploadedFileContent(".mp3", fakeScript)).toBe(false);

    // 8. Hosted email delivery fails closed without exposing verification URLs when SMTP is missing
    const prevVercel = process.env.VERCEL;
    const prevSmtpHost = process.env.SMTP_HOST;
    try {
      process.env.VERCEL = "1";
      delete process.env.SMTP_HOST;
      await expect(
        sendTransactionalEmail({
          to: "prod.check@tasker.test",
          subject: "Verify",
          text: "Verify",
          html: "<p>Verify</p>",
          actionUrl: "https://task-remainder-puce.vercel.app/api/auth/verify-email?token=secret",
        }),
      ).rejects.toThrow(/SMTP/i);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    }
  });

  it("Stability & Reliability: handles DST reminder/alarm scheduling, concurrent delivery dedup, resilient HTTP retries, and PII-safe logging", async () => {
    const user = await createUserAccount({
      email: "stability.dst@tasker.test",
      fullName: "Stability Tester",
      passwordHash: hashPassword("Stable#2026"),
      authProvider: "email",
      emailVerified: true,
      timezone: "America/New_York",
    });

    // 1. DST transition day verification: 2026-03-08 09:00 America/New_York is EDT (UTC-4 => 13:00Z)
    const dstUtc = zonedWallClockToUtc("2026-03-08", "09:00", "America/New_York");
    expect(dstUtc.toISOString()).toBe("2026-03-08T13:00:00.000Z");

    const [task] = await createTaskWithRecurrence(user.id, {
      title: "DST Reminder Task",
      scheduledDate: "2026-03-08",
      startTime: "09:00",
      timezone: "America/New_York",
      priority: "medium",
      categoryName: "Personal",
      reminderOffsetMinutes: 15,
    });
    const habit = await createHabit(user.id, {
      title: "Hydrate Daily",
      category: "other",
      frequency: "daily",
      targetDaysPerWeek: 7,
      reminderTime: "08:00",
    });

    // 2. Concurrent reminder + habit delivery at due time produces zero duplicate notifications
    const { processDueReminders } = await import("../src/lib/reminders");
    const dueNow = new Date("2026-03-08T12:50:00.000Z"); // 08:50 EDT (10m before 09:00 => past 08:45 reminder and 08:00 habit)
    const [d1, d2] = await Promise.all([
      processDueReminders({ userId: user.id, now: dueNow }),
      processDueReminders({ userId: user.id, now: dueNow }),
    ]);
    expect(d1.deliveredNotifications + d2.deliveredNotifications).toBe(2);
    const allNotifs = await listNotifications(user.id, 20);
    expect(allNotifs.filter((n) => n.taskId === task.id)).toHaveLength(1);
    expect(allNotifs.filter((n) => n.body.includes(`[habit:${habit.id}:2026-03-08]`))).toHaveLength(1);

    // 3. Reopening 5 days later catches up streak evaluation cleanly
    const streakAfterGap = await evaluateUserStreak(user.id, "America/New_York", new Date("2026-03-13T15:00:00.000Z"));
    expect(streakAfterGap.currentStreak).toBe(0);

    // 4. Resilient HTTP retries GET on transient 503 and times out cleanly on hanging fetches
    const { fetchWithResilience, RequestTimeoutError } = await import("../src/lib/http");
    const origFetch = globalThis.fetch;
    try {
      let getCalls = 0;
      globalThis.fetch = (async () => {
        getCalls += 1;
        if (getCalls === 1) return new Response("unavailable", { status: 503 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;
      const retried = await fetchWithResilience("https://local.test/ok", {}, { retries: 1, retryDelayMs: 10 });
      expect(retried.status).toBe(200);
      expect(getCalls).toBe(2);

      // Timeout throws RequestTimeoutError cleanly
      globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        })) as typeof fetch;
      await expect(
        fetchWithResilience("https://local.test/hang", { method: "POST" }, { timeoutMs: 25 }),
      ).rejects.toBeInstanceOf(RequestTimeoutError);
    } finally {
      globalThis.fetch = origFetch;
    }

    // 5. Telemetry PII scrubbing redacts email, Bearer tokens, and connection strings
    const { logOperationalEvent } = await import("../src/lib/observability");
    let capturedLog = "";
    const origWarn = console.warn;
    try {
      console.warn = (msg?: unknown) => {
        capturedLog = String(msg ?? "");
      };
      logOperationalEvent({
        category: "auth_failure",
        level: "warn",
        event: "test_scrub",
        detail: "user=alice@tasker.test Authorization: Bearer secret123 db=postgresql://user:pass@host/db",
      });
      expect(capturedLog).not.toContain("alice@tasker.test");
      expect(capturedLog).not.toContain("secret123");
      expect(capturedLog).not.toContain("user:pass@host");
      expect(capturedLog).toContain("[redacted-email]");
    } finally {
      console.warn = origWarn;
    }
  });

  it("verifies i18n dictionary key parity, SQL-escaped note search, and routine isolation", async () => {
    const { en } = await import("../src/lib/i18n/en");
    const { hi } = await import("../src/lib/i18n/hi");
    const { mr } = await import("../src/lib/i18n/mr");

    const flattenKeys = (obj: Record<string, unknown>, prefix = ""): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object") {
          Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
        } else {
          out[key] = String(v ?? "");
        }
      }
      return out;
    };

    const enFlat = flattenKeys(en);
    const hiFlat = flattenKeys(hi);
    const mrFlat = flattenKeys(mr);
    expect(Object.keys(hiFlat).sort()).toEqual(Object.keys(enFlat).sort());
    expect(Object.keys(mrFlat).sort()).toEqual(Object.keys(enFlat).sort());

    const extractPlaceholders = (s: string) =>
      [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
    for (const [k, enVal] of Object.entries(enFlat)) {
      expect(hiFlat[k].trim().length, `hi missing non-empty value for ${k}`).toBeGreaterThan(0);
      expect(mrFlat[k].trim().length, `mr missing non-empty value for ${k}`).toBeGreaterThan(0);
      expect(extractPlaceholders(hiFlat[k]), `hi placeholder mismatch at ${k}`).toEqual(
        extractPlaceholders(enVal),
      );
      expect(extractPlaceholders(mrFlat[k]), `mr placeholder mismatch at ${k}`).toEqual(
        extractPlaceholders(enVal),
      );
    }

    const owner = await createUserAccount({
      email: "mission.notes.owner@tasker.test",
      fullName: "Notes Owner",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });
    const other = await createUserAccount({
      email: "mission.notes.other@tasker.test",
      fullName: "Notes Other",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    await createNote(owner.id, {
      noteDate: "2026-12-21",
      title: "Budget 100% Complete",
      content: "Review Q4 numbers",
      mood: "focused",
    });
    await createNote(owner.id, {
      noteDate: "2026-12-21",
      title: "Grocery List",
      content: "Apples and oats",
      mood: "calm",
    });

    const pctMatches = await listNotes(owner.id, "%");
    expect(pctMatches).toHaveLength(1);
    expect(pctMatches[0].title).toBe("Budget 100% Complete");
    expect(await listNotes(other.id, "Budget")).toHaveLength(0);

    const routine = await createRoutine(owner.id, {
      period: "morning",
      title: "Morning Meditation",
      timeSlot: "07:00",
      durationMinutes: 15,
    });
    expect(await listRoutines(other.id)).toHaveLength(0);
    expect(await toggleRoutineCompletedToday(other.id, routine.id, "2026-12-21")).toBeNull();
    const toggledOnce = await toggleRoutineCompletedToday(owner.id, routine.id, "2026-12-21");
    expect(toggledOnce?.lastCompletedDate).toBe("2026-12-21");
    const toggledTwice = await toggleRoutineCompletedToday(owner.id, routine.id, "2026-12-21");
    expect(toggledTwice?.lastCompletedDate).toBeNull();
    expect(await deleteRoutine(other.id, routine.id)).toBe(false);
    expect(await deleteRoutine(owner.id, routine.id)).toBe(true);
  });

  it("handles concurrent task completion, optimistic conflict rejection, atomic habit toggles, persisted idempotency, and SQL insights aggregation", async () => {
    const user = await createUserAccount({
      email: "scale.concurrency@tasker.test",
      fullName: "Scale Tester",
      passwordHash: hashPassword("Tasker#2026"),
      authProvider: "email",
      emailVerified: true,
    });

    // 1. Concurrent completions on the same hard task award +3 Gems strictly once
    const [task] = await createTaskWithRecurrence(user.id, {
      title: "100% Critical Launch Checklist",
      scheduledDate: "2026-12-21",
      priority: "urgent",
      categoryName: "Work",
      difficulty: "hard",
    });
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        updateTaskById(user.id, task.id, { status: "completed", confirmCompletion: true }),
      ),
    );
    expect(results.every((r) => r?.status === "completed")).toBe(true);
    expect((await getUserGems(user.id)).balance).toBe(3);

    // 2. Optimistic concurrency check: stale expectedUpdatedAt rejects cleanly without overwriting newer edit
    const [syncTask] = await createTaskWithRecurrence(user.id, {
      title: "Multi-Device Draft",
      scheduledDate: "2026-12-21",
      priority: "medium",
      categoryName: "Personal",
    });
    await new Promise((r) => setTimeout(r, 10));
    const editedOnDeviceA = await updateTaskById(user.id, syncTask.id, {
      title: "Device A Edited Title",
      expectedUpdatedAt: syncTask.updatedAt,
    });
    expect(editedOnDeviceA?.title).toBe("Device A Edited Title");
    await expect(
      updateTaskById(user.id, syncTask.id, {
        title: "Stale Device B Overwrite",
        expectedUpdatedAt: syncTask.updatedAt,
      }),
    ).rejects.toBeInstanceOf(TaskConflictError);
    expect((await getTaskById(user.id, syncTask.id))?.title).toBe("Device A Edited Title");

    // 3. Concurrent habit toggle executes cleanly without unique constraint collision
    const habit = await createHabit(user.id, {
      title: "Concurrent Stretch",
      category: "exercise",
      frequency: "daily",
      targetDaysPerWeek: 7,
    });
    const toggles = await Promise.all(
      Array.from({ length: 6 }, () => toggleHabitCompletion(user.id, habit.id, "UTC", "2026-12-21")),
    );
    expect(toggles.every((r) => r.habit !== null)).toBe(true);

    // 4. Persistent DB-backed idempotency keys
    await saveIdempotencyKeyResult("task:scale:k1", 201, { ok: true, id: "t1" });
    const cached = await getIdempotencyKeyResult("task:scale:k1");
    expect(cached).toEqual({ statusCode: 201, body: { ok: true, id: "t1" } });

    // 5. SQL-pushed listTasks wildcard escaping + SQL-aggregated getProductivityInsights
    const pctTasks = await listTasks(user.id, { search: "%" });
    expect(pctTasks.map((t) => t.title)).toEqual(["100% Critical Launch Checklist"]);
    const insights = await getProductivityInsights(user.id, "UTC");
    expect(insights.byCategory["Work"]?.completed).toBe(1);
    expect(insights.pendingTotal).toBe(1);

    // 6. Selective planner hydration (getTaskStatusesByIds) & parallel exportUserData
    const { generateAndSaveDailyPlan, getSavedDailyPlan, applyAcceptedDailyPlan } = await import(
      "../src/lib/db/planner-repo"
    );
    const [planTask] = await createTaskWithRecurrence(user.id, {
      title: "Planner Focus Block",
      scheduledDate: "2026-12-22",
      priority: "high",
      categoryName: "Work",
      difficulty: "medium",
    });
    const statusMap = await getTaskStatusesByIds(user.id, [task.id, planTask.id]);
    expect(statusMap.get(task.id)).toBe("completed");
    expect(statusMap.get(planTask.id)).toBe("pending");

    const draft = await generateAndSaveDailyPlan(user.id, {
      planDate: "2026-12-22",
      timezone: "UTC",
      availableStartTime: "09:00",
      availableEndTime: "18:00",
    });
    expect(draft.items.some((i) => i.taskId === planTask.id)).toBe(true);
    await applyAcceptedDailyPlan(user.id, "2026-12-22", "UTC");
    await updateTaskById(user.id, planTask.id, { status: "completed", confirmCompletion: true });
    const reloadedPlan = await getSavedDailyPlan(user.id, "2026-12-22", "UTC");
    expect(reloadedPlan?.progress.completedPlannedCount).toBeGreaterThanOrEqual(1);

    const exported = await exportUserData(user.id);
    expect(exported.user?.id).toBe(user.id);
    expect(exported.schemaVersion).toBe(2);
    expect(typeof exported.exportedAt).toBe("string");
    expect(exported.tasks.length).toBeGreaterThanOrEqual(3);
    expect(exported.habits.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(exported.alarms)).toBe(true);
    expect(exported.streak.userId).toBe(user.id);
    expect(exported.gems.userId).toBe(user.id);
    expect(JSON.stringify(exported)).not.toContain("passwordHash");
  });

  it("formats and wires the developer credit once across shared root layouts with dynamic year", async () => {
    const { formatDeveloperCredit } = await import("../src/components/DeveloperCredit");
    const currentYear = new Date().getFullYear();
    expect(formatDeveloperCredit()).toBe(`Developed by Gaurav Tuwar © ${currentYear}`);
    expect(formatDeveloperCredit(2030)).toBe("Developed by Gaurav Tuwar © 2030");

    const rootLayoutSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/layout.tsx"),
      "utf8",
    );
    expect(rootLayoutSource.match(/<DeveloperCredit\b/g)?.length).toBe(1);

    const globalErrorSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/global-error.tsx"),
      "utf8",
    );
    expect(globalErrorSource.match(/Developed by Gaurav Tuwar ©/g)?.length).toBe(1);
  });

  it("enforces notification categories, quiet hours, lock-screen redaction, and safe Android deep links", async () => {
    const {
      DEFAULT_NOTIFICATION_SETTINGS,
      normalizeNotificationSettings,
      isWithinQuietHours,
      shouldDeliverNotificationCategory,
      buildPrivacyAwarePushText,
    } = await import("../src/lib/notifications-config");
    const { sanitizeNativeDeepLinkPath } = await import("../src/lib/android-bridge");

    const normalized = normalizeNotificationSettings({
      categories: { habits: false, planner: false },
      quietHoursEnabled: true,
      quietHoursStart: "22:00",
      quietHoursEnd: "07:00",
      hideSensitiveOnLockScreen: true,
    });
    expect(normalized.categories.tasks).toBe(true);
    expect(normalized.categories.habits).toBe(false);
    expect(normalized.categories.planner).toBe(false);
    expect(normalizeNotificationSettings("invalid-json")).toEqual(DEFAULT_NOTIFICATION_SETTINGS);

    // Overnight quiet hours: 23:30 IST & 06:15 IST are inside; 14:00 IST is outside
    const ist2330 = new Date("2026-12-23T18:00:00Z"); // 23:30+05:30
    const ist0615 = new Date("2026-12-24T00:45:00Z"); // 06:15+05:30
    const ist1400 = new Date("2026-12-24T08:30:00Z"); // 14:00+05:30
    expect(isWithinQuietHours(normalized, "Asia/Kolkata", ist2330)).toBe(true);
    expect(isWithinQuietHours(normalized, "Asia/Kolkata", ist0615)).toBe(true);
    expect(isWithinQuietHours(normalized, "Asia/Kolkata", ist1400)).toBe(false);

    // Tasks blocked during quiet hours, alarms always allowed
    expect(shouldDeliverNotificationCategory(normalized, "tasks", "Asia/Kolkata", ist2330)).toBe(false);
    expect(shouldDeliverNotificationCategory(normalized, "tasks", "Asia/Kolkata", ist1400)).toBe(true);
    expect(shouldDeliverNotificationCategory(normalized, "habits", "Asia/Kolkata", ist1400)).toBe(false);
    expect(shouldDeliverNotificationCategory(normalized, "alarms", "Asia/Kolkata", ist2330)).toBe(true);

    // Same-day quiet hours window
    const daytimeQuiet = normalizeNotificationSettings({
      quietHoursEnabled: true,
      quietHoursStart: "13:00",
      quietHoursEnd: "15:00",
    });
    expect(isWithinQuietHours(daytimeQuiet, "Asia/Kolkata", ist1400)).toBe(true);
    expect(isWithinQuietHours(daytimeQuiet, "Asia/Kolkata", ist2330)).toBe(false);

    // Lock-screen sensitive detail redaction
    const redacted = buildPrivacyAwarePushText(
      "tasks",
      "Secret Salary Negotiation",
      "Meet CFO at 4pm",
      normalized,
    );
    expect(redacted.title).toBe("TASKER Reminder");
    expect(redacted.body).not.toContain("Salary");

    const open = buildPrivacyAwarePushText(
      "tasks",
      "Morning Stretch",
      "Do 10 minutes",
      { ...normalized, hideSensitiveOnLockScreen: false },
    );
    expect(open.title).toBe("Morning Stretch");

    // Safe deep link sanitizer
    expect(sanitizeNativeDeepLinkPath("/alarms?ring=a1")).toBe("/alarms?ring=a1");
    expect(sanitizeNativeDeepLinkPath("https://evil.example/steal")).toBeNull();
    expect(sanitizeNativeDeepLinkPath("//evil.example")).toBeNull();
  });
});
