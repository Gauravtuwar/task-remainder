import crypto from "node:crypto";
import {
  addDaysToDateString,
  getCurrentTimeString,
  getTodayDateString,
  isTaskOverdue,
} from "./dates";
import type {
  DailyPlanConflict,
  DailyPlanPostponeSuggestion,
  DailyPlanProgress,
  DailyPlanRecommendations,
  DailyPlanScheduleItem,
  PlannerDurationSource,
  PlannerUrgencyLevel,
  TaskDifficulty,
  TaskPriority,
  TaskRecord,
} from "@/types/seasona";

export interface PlannerGenerationInput {
  planDate?: string;
  timezone: string;
  tasks: TaskRecord[];
  availableStartTime?: string;
  availableEndTime?: string;
  maxTasks?: number;
  now?: Date;
}

export interface GeneratedDailyPlanPayload {
  planDate: string;
  availableStartTime: string;
  availableEndTime: string;
  usedExternalAi: boolean;
  items: DailyPlanScheduleItem[];
  conflicts: DailyPlanConflict[];
  postponeSuggestions: DailyPlanPostponeSuggestion[];
  recommendations: DailyPlanRecommendations;
}

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function roundUpTo15Minutes(hhmm: string): number {
  const mins = timeToMinutes(hhmm);
  return Math.ceil(mins / 15) * 15;
}

function priorityWeight(priority: TaskPriority): number {
  switch (priority) {
    case "urgent":
      return 100;
    case "high":
      return 70;
    case "medium":
    case "normal":
      return 45;
    case "low":
      return 20;
    default:
      return 40;
  }
}

function difficultyWeight(difficulty: TaskDifficulty): number {
  switch (difficulty) {
    case "hard":
      return 6;
    case "medium":
      return 3;
    default:
      return 0;
  }
}

export function resolveTaskDuration(task: TaskRecord): {
  minutes: number;
  source: PlannerDurationSource;
} {
  if (task.targetDurationMinutes && task.targetDurationMinutes > 0) {
    return {
      minutes: Math.max(5, Math.min(360, task.targetDurationMinutes)),
      source: "user_provided",
    };
  }
  if (task.startTime && task.endTime) {
    const startM = timeToMinutes(task.startTime);
    const endM = timeToMinutes(task.endTime);
    if (endM > startM) {
      return {
        minutes: Math.max(5, Math.min(360, endM - startM)),
        source: "user_time_window",
      };
    }
  }
  const estimated =
    task.difficulty === "hard" ? 60 : task.difficulty === "medium" ? 35 : 20;
  return { minutes: estimated, source: "ai_estimated" };
}

function classifyUrgency(
  task: TaskRecord,
  planDate: string,
  timezone: string,
  now: Date,
): PlannerUrgencyLevel {
  if (isTaskOverdue(task.scheduledDate, task.startTime, task.status, timezone, now)) {
    return "overdue";
  }
  if (task.scheduledDate <= planDate) {
    return "due_today";
  }
  const soonCutoff = addDaysToDateString(planDate, 2);
  if (task.scheduledDate <= soonCutoff) {
    return "upcoming";
  }
  return "flexible";
}

function computeCandidateScore(
  task: TaskRecord,
  urgency: PlannerUrgencyLevel,
  planDate: string,
): number {
  const urgencyBonus =
    urgency === "overdue"
      ? 120
      : urgency === "due_today"
        ? 65
        : task.scheduledDate === addDaysToDateString(planDate, 1)
          ? 20
          : 5;
  return (
    urgencyBonus +
    priorityWeight(task.priority) +
    difficultyWeight(task.difficulty)
  );
}

interface BusyInterval {
  start: number;
  end: number;
}

function insertSortedInterval(intervals: BusyInterval[], start: number, end: number): void {
  intervals.push({ start, end });
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
}

function findNextOpenSlot(
  intervals: BusyInterval[],
  windowStart: number,
  windowEnd: number,
  duration: number,
): { start: number; end: number } | null {
  let cursor = windowStart;
  for (const iv of intervals) {
    if (iv.end <= cursor) continue;
    if (iv.start - cursor >= duration) {
      return { start: cursor, end: cursor + duration };
    }
    cursor = Math.max(cursor, iv.end);
    if (cursor + duration > windowEnd) return null;
  }
  if (cursor + duration <= windowEnd) {
    return { start: cursor, end: cursor + duration };
  }
  return null;
}

async function queryOptionalPlannerCoaching(params: {
  planDate: string;
  availableMinutes: number;
  scheduledCount: number;
  overdueCount: number;
  conflictCount: number;
  postponeCount: number;
  startFirstTitle: string | null;
  urgentTitles: string[];
  postponeTitles: string[];
}): Promise<{
  urgentSummary?: string;
  postponeSummary?: string;
  productivityTip?: string;
} | null> {
  const systemPrompt =
    "You are TASKER's daily planning coach. Respond ONLY with strict JSON having keys urgentSummary, postponeSummary, productivityTip (each 1 concise factual sentence referencing only provided numbers and titles).";
  const userSummary = JSON.stringify(params);

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(4000),
          body: JSON.stringify({
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 240 },
            contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\n${userSummary}` }] }],
          }),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          return {
            urgentSummary:
              typeof parsed.urgentSummary === "string"
                ? parsed.urgentSummary.slice(0, 260)
                : undefined,
            postponeSummary:
              typeof parsed.postponeSummary === "string"
                ? parsed.postponeSummary.slice(0, 260)
                : undefined,
            productivityTip:
              typeof parsed.productivityTip === "string"
                ? parsed.productivityTip.slice(0, 260)
                : undefined,
          };
        }
      }
    } catch {
      // graceful fallback to local planner
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          max_tokens: 240,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userSummary },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = json.choices?.[0]?.message?.content?.trim();
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          return {
            urgentSummary:
              typeof parsed.urgentSummary === "string"
                ? parsed.urgentSummary.slice(0, 260)
                : undefined,
            postponeSummary:
              typeof parsed.postponeSummary === "string"
                ? parsed.postponeSummary.slice(0, 260)
                : undefined,
            productivityTip:
              typeof parsed.productivityTip === "string"
                ? parsed.productivityTip.slice(0, 260)
                : undefined,
          };
        }
      }
    } catch {
      // graceful fallback to local planner
    }
  }

  return null;
}

export async function generateIntelligentDailyPlan(
  input: PlannerGenerationInput,
): Promise<GeneratedDailyPlanPayload> {
  const now = input.now ?? new Date();
  const todayStr = getTodayDateString(input.timezone, now);
  const planDate = input.planDate || todayStr;

  let startMin: number;
  if (input.availableStartTime) {
    startMin = timeToMinutes(input.availableStartTime);
  } else if (planDate === todayStr) {
    const roundedNow = roundUpTo15Minutes(getCurrentTimeString(input.timezone, now));
    startMin = Math.max(8 * 60, Math.min(20 * 60, roundedNow));
  } else {
    startMin = 9 * 60;
  }

  let endMin = input.availableEndTime ? timeToMinutes(input.availableEndTime) : 21 * 60;
  if (endMin <= startMin) {
    endMin = Math.min(23 * 60 + 45, startMin + 120);
  }

  const availableStartTime = minutesToTime(startMin);
  const availableEndTime = minutesToTime(endMin);
  const availableMinutes = Math.max(15, endMin - startMin);

  const approachingCutoff = addDaysToDateString(planDate, 2);
  const pendingCandidates = input.tasks.filter(
    (t) =>
      t.status === "pending" &&
      !t.isBreak &&
      (t.scheduledDate <= planDate || t.scheduledDate <= approachingCutoff),
  );

  const scored = pendingCandidates
    .map((task) => {
      const urgency = classifyUrgency(task, planDate, input.timezone, now);
      const dur = resolveTaskDuration(task);
      const score = computeCandidateScore(task, urgency, planDate);
      return {
        task,
        urgency,
        durationMinutes: dur.minutes,
        durationSource: dur.source,
        score,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.task.scheduledDate.localeCompare(b.task.scheduledDate) ||
        (a.task.startTime || "23:59").localeCompare(b.task.startTime || "23:59"),
    );

  // Detect conflicts among fixed-time pending tasks on planDate
  const fixedToday = scored
    .filter((c) => c.task.scheduledDate === planDate && Boolean(c.task.startTime))
    .sort((a, b) => b.score - a.score);

  const conflicts: DailyPlanConflict[] = [];
  const conflictPairsSeen = new Set<string>();
  for (let i = 0; i < fixedToday.length; i += 1) {
    for (let j = i + 1; j < fixedToday.length; j += 1) {
      const a = fixedToday[i];
      const b = fixedToday[j];
      const aStart = timeToMinutes(a.task.startTime!);
      const aEnd = aStart + a.durationMinutes;
      const bStart = timeToMinutes(b.task.startTime!);
      const bEnd = bStart + b.durationMinutes;
      if (aStart < bEnd && aEnd > bStart) {
        const key = [a.task.id, b.task.id].sort().join(":");
        if (!conflictPairsSeen.has(key)) {
          conflictPairsSeen.add(key);
          const overlapStart = Math.max(aStart, bStart);
          const overlapEnd = Math.min(aEnd, bEnd);
          conflicts.push({
            conflictId: crypto.randomUUID(),
            taskAId: a.task.id,
            taskATitle: a.task.title,
            taskBId: b.task.id,
            taskBTitle: b.task.title,
            overlapWindow: `${minutesToTime(overlapStart)}–${minutesToTime(overlapEnd)}`,
            suggestion: `Keep "${a.task.title}" in its slot and move "${b.task.title}" to the next open block.`,
          });
        }
      }
    }
  }

  const busyIntervals: BusyInterval[] = [];
  const scheduledTaskBlocks: Array<
    DailyPlanScheduleItem & { _startMin: number; _endMin: number }
  > = [];
  const unanchoredQueue: typeof scored = [];
  const assignedTaskIds = new Set<string>();

  const maxTasksAllowed = input.maxTasks ?? 12;

  // Step 1: Anchor non-conflicting fixed-time tasks inside available window
  for (const item of fixedToday) {
    if (assignedTaskIds.size >= maxTasksAllowed) break;
    const fixedStart = timeToMinutes(item.task.startTime!);
    const fixedEnd = fixedStart + item.durationMinutes;
    const fitsWindow = fixedStart >= startMin && fixedEnd <= endMin;
    const overlapsExisting = busyIntervals.some(
      (iv) => fixedStart < iv.end && fixedEnd > iv.start,
    );

    if (fitsWindow && !overlapsExisting) {
      insertSortedInterval(busyIntervals, fixedStart, fixedEnd);
      assignedTaskIds.add(item.task.id);
      scheduledTaskBlocks.push({
        itemId: `task-${item.task.id}`,
        kind: "task",
        taskId: item.task.id,
        title: item.task.title,
        categoryName: item.task.categoryName,
        priority: item.task.priority,
        difficulty: item.task.difficulty,
        originalScheduledDate: item.task.scheduledDate,
        originalStartTime: item.task.startTime,
        originalEndTime: item.task.endTime,
        plannedStartTime: minutesToTime(fixedStart),
        plannedEndTime: minutesToTime(fixedEnd),
        durationMinutes: item.durationMinutes,
        durationSource: item.durationSource,
        urgencyLevel: item.urgency,
        orderIndex: 0,
        accepted: true,
        reason: `Anchored to your scheduled ${minutesToTime(fixedStart)} slot (${item.task.priority} priority).`,
        isTaskCompleted: false,
        _startMin: fixedStart,
        _endMin: fixedEnd,
      });
    } else {
      unanchoredQueue.push(item);
    }
  }

  for (const item of scored) {
    if (assignedTaskIds.has(item.task.id)) continue;
    if (unanchoredQueue.some((q) => q.task.id === item.task.id)) continue;
    unanchoredQueue.push(item);
  }

  // Re-sort remaining queue strictly by urgency & priority score
  unanchoredQueue.sort(
    (a, b) =>
      b.score - a.score ||
      a.task.scheduledDate.localeCompare(b.task.scheduledDate),
  );

  // Step 2: Assign open slots cleanly & postpone overflow items
  const postponeSuggestions: DailyPlanPostponeSuggestion[] = [];
  const nextDayStr = addDaysToDateString(planDate, 1);

  for (const item of unanchoredQueue) {
    // Only pull future tasks if already assigned < 3 today/overdue tasks and high urgency
    const isFuture = item.task.scheduledDate > planDate;
    if (isFuture && scheduledTaskBlocks.length >= 4) {
      continue;
    }

    if (scheduledTaskBlocks.length >= maxTasksAllowed) {
      if (!isFuture) {
        postponeSuggestions.push({
          taskId: item.task.id,
          title: item.task.title,
          priority: item.task.priority,
          scheduledDate: item.task.scheduledDate,
          recommendedDate: nextDayStr,
          estimatedMinutes: item.durationMinutes,
          durationSource: item.durationSource,
          reason: "Reaches your daily task limit to prevent overload.",
          accepted: true,
        });
      }
      continue;
    }

    const slot = findNextOpenSlot(
      busyIntervals,
      startMin,
      endMin,
      item.durationMinutes,
    );

    if (!slot) {
      if (!isFuture) {
        postponeSuggestions.push({
          taskId: item.task.id,
          title: item.task.title,
          priority: item.task.priority,
          scheduledDate: item.task.scheduledDate,
          recommendedDate: nextDayStr,
          estimatedMinutes: item.durationMinutes,
          durationSource: item.durationSource,
          reason: "Exceeds today's remaining available time window.",
          accepted: true,
        });
      }
      continue;
    }

    insertSortedInterval(busyIntervals, slot.start, slot.end);
    assignedTaskIds.add(item.task.id);
    const reasonText =
      item.urgency === "overdue"
        ? "Overdue item prioritized for immediate catch-up."
        : isFuture
          ? `Deadline on ${item.task.scheduledDate}; early slot available today.`
          : `Scheduled by ${item.task.priority} priority and ${
              item.durationSource === "ai_estimated"
                ? `estimated ~${item.durationMinutes}m duration.`
                : `${item.durationMinutes}m user duration.`
            }`;

    scheduledTaskBlocks.push({
      itemId: `task-${item.task.id}`,
      kind: "task",
      taskId: item.task.id,
      title: item.task.title,
      categoryName: item.task.categoryName,
      priority: item.task.priority,
      difficulty: item.task.difficulty,
      originalScheduledDate: item.task.scheduledDate,
      originalStartTime: item.task.startTime,
      originalEndTime: item.task.endTime,
      plannedStartTime: minutesToTime(slot.start),
      plannedEndTime: minutesToTime(slot.end),
      durationMinutes: item.durationMinutes,
      durationSource: item.durationSource,
      urgencyLevel: item.urgency,
      orderIndex: 0,
      accepted: true,
      reason: reasonText,
      isTaskCompleted: false,
      _startMin: slot.start,
      _endMin: slot.end,
    });
  }

  // Sort chronologically
  scheduledTaskBlocks.sort((a, b) => a._startMin - b._startMin);

  // Step 3: Insert realistic breaks between focus sessions when gap permits
  const combinedItems: DailyPlanScheduleItem[] = [];
  let focusStreakMin = 0;

  for (let i = 0; i < scheduledTaskBlocks.length; i += 1) {
    const cur = scheduledTaskBlocks[i];
    const cleanItem: DailyPlanScheduleItem = {
      itemId: cur.itemId,
      kind: cur.kind,
      taskId: cur.taskId,
      title: cur.title,
      categoryName: cur.categoryName,
      priority: cur.priority,
      difficulty: cur.difficulty,
      originalScheduledDate: cur.originalScheduledDate,
      originalStartTime: cur.originalStartTime,
      originalEndTime: cur.originalEndTime,
      plannedStartTime: cur.plannedStartTime,
      plannedEndTime: cur.plannedEndTime,
      durationMinutes: cur.durationMinutes,
      durationSource: cur.durationSource,
      urgencyLevel: cur.urgencyLevel,
      orderIndex: combinedItems.length,
      accepted: true,
      reason: cur.reason,
      isTaskCompleted: false,
    };
    combinedItems.push(cleanItem);
    focusStreakMin += cur.durationMinutes;

    const next = scheduledTaskBlocks[i + 1];
    if (next && (focusStreakMin >= 55 || cur.difficulty === "hard")) {
      const gapBetween = next._startMin - cur._endMin;
      if (gapBetween >= 10) {
        const breakDur = Math.min(15, gapBetween);
        combinedItems.push({
          itemId: `break-${i}-${cur._endMin}`,
          kind: "break",
          taskId: null,
          title: "Recovery break & hydration",
          categoryName: "Health",
          priority: null,
          difficulty: null,
          originalScheduledDate: null,
          originalStartTime: null,
          originalEndTime: null,
          plannedStartTime: minutesToTime(cur._endMin),
          plannedEndTime: minutesToTime(cur._endMin + breakDur),
          durationMinutes: breakDur,
          durationSource: "ai_estimated",
          urgencyLevel: "flexible",
          orderIndex: combinedItems.length,
          accepted: true,
          reason: "Suggested recharge interval after sustained focus.",
          isTaskCompleted: false,
        });
        focusStreakMin = 0;
      } else if (cur._endMin + 10 <= endMin) {
        // Reserve 10m break only if subsequent blocks shift cleanly without pushing past window
        const canShift = scheduledTaskBlocks
          .slice(i + 1)
          .every((b, idx, arr) => {
            const shiftedEnd = b._endMin + 10;
            if (shiftedEnd > endMin) return false;
            const nextOrig = arr[idx + 1];
            return !nextOrig || shiftedEnd <= nextOrig._startMin + 10;
          });
        if (canShift) {
          for (let j = i + 1; j < scheduledTaskBlocks.length; j += 1) {
            scheduledTaskBlocks[j]._startMin += 10;
            scheduledTaskBlocks[j]._endMin += 10;
            scheduledTaskBlocks[j].plannedStartTime = minutesToTime(scheduledTaskBlocks[j]._startMin);
            scheduledTaskBlocks[j].plannedEndTime = minutesToTime(scheduledTaskBlocks[j]._endMin);
          }
          combinedItems.push({
            itemId: `break-${i}-${cur._endMin}`,
            kind: "break",
            taskId: null,
            title: "Recovery break & stretch",
            categoryName: "Health",
            priority: null,
            difficulty: null,
            originalScheduledDate: null,
            originalStartTime: null,
            originalEndTime: null,
            plannedStartTime: minutesToTime(cur._endMin),
            plannedEndTime: minutesToTime(cur._endMin + 10),
            durationMinutes: 10,
            durationSource: "ai_estimated",
            urgencyLevel: "flexible",
            orderIndex: combinedItems.length,
            accepted: true,
            reason: "Short 10-minute reset to sustain concentration.",
            isTaskCompleted: false,
          });
          focusStreakMin = 0;
        }
      }
    }
  }

  // Order recommendation picks highest-scoring scheduled task to start first
  const startFirst =
    scored.find((s) => scheduledTaskBlocks.some((b) => b.taskId === s.task.id)) ||
    scored[0] ||
    null;

  const urgentItems = scored.filter(
    (s) =>
      s.urgency === "overdue" ||
      s.task.priority === "urgent" ||
      s.task.priority === "high",
  );
  const overdueCount = scored.filter((s) => s.urgency === "overdue").length;
  const totalEstimatedMinutes = scheduledTaskBlocks.reduce(
    (acc, item) => acc + item.durationMinutes,
    0,
  );

  const defaultUrgentSummary =
    scheduledTaskBlocks.length === 0
      ? "No pending tasks are scheduled right now. Add a quick task to build your day plan."
      : urgentItems.length > 0
        ? `${urgentItems.length} priority item${urgentItems.length === 1 ? "" : "s"} need attention${
            overdueCount > 0 ? ` (${overdueCount} overdue)` : ""
          } — tackle "${startFirst?.task.title || urgentItems[0].task.title}" first.`
        : `No overdue bottlenecks today; start smoothly with "${startFirst?.task.title}".`;

  const defaultPostponeSummary =
    postponeSuggestions.length > 0
      ? `${postponeSuggestions.length} lower-priority task${
          postponeSuggestions.length === 1 ? "" : "s"
        } can move to ${nextDayStr} so today's workload remains achievable.`
      : "Everything fits comfortably within your selected availability window.";

  const defaultTip =
    conflicts.length > 0
      ? `Resolved ${conflicts.length} overlapping schedule conflict${conflicts.length === 1 ? "" : "s"} by separating colliding blocks.`
      : totalEstimatedMinutes > 0
        ? `Aim for ${scheduledTaskBlocks.length} focused completion${scheduledTaskBlocks.length === 1 ? "" : "s"} totaling ~${totalEstimatedMinutes}m (~${Math.round((totalEstimatedMinutes / 60) * 10) / 10}h) with built-in recovery breaks.`
        : "Use Quick Add above to schedule your top 1–3 priorities for today.";

  const externalCoaching =
    scheduledTaskBlocks.length > 0
      ? await queryOptionalPlannerCoaching({
          planDate,
          availableMinutes,
          scheduledCount: scheduledTaskBlocks.length,
          overdueCount,
          conflictCount: conflicts.length,
          postponeCount: postponeSuggestions.length,
          startFirstTitle: startFirst?.task.title || null,
          urgentTitles: urgentItems.slice(0, 4).map((u) => u.task.title),
          postponeTitles: postponeSuggestions.slice(0, 4).map((p) => p.title),
        })
      : null;

  return {
    planDate,
    availableStartTime,
    availableEndTime,
    usedExternalAi: Boolean(externalCoaching),
    items: combinedItems.map((it, idx) => ({ ...it, orderIndex: idx })),
    conflicts,
    postponeSuggestions,
    recommendations: {
      startFirstTaskId: startFirst?.task.id || null,
      startFirstTitle: startFirst?.task.title || null,
      urgentTaskIds: urgentItems.slice(0, 5).map((u) => u.task.id),
      urgentSummary: externalCoaching?.urgentSummary || defaultUrgentSummary,
      postponeSummary: externalCoaching?.postponeSummary || defaultPostponeSummary,
      productivityTip: externalCoaching?.productivityTip || defaultTip,
      realisticTargetCount: scheduledTaskBlocks.length,
      totalEstimatedMinutes,
      availableMinutes,
    },
  };
}

export function computePlanProgress(
  items: DailyPlanScheduleItem[],
  tasksById: Map<string, TaskRecord>,
): { items: DailyPlanScheduleItem[]; progress: DailyPlanProgress } {
  const enriched = items.map((item) => {
    if (item.kind !== "task" || !item.taskId) return item;
    const liveTask = tasksById.get(item.taskId);
    return {
      ...item,
      isTaskCompleted: liveTask ? liveTask.status === "completed" : Boolean(item.isTaskCompleted),
    };
  });

  const taskItems = enriched.filter((i) => i.kind === "task");
  const acceptedItems = taskItems.filter((i) => i.accepted);
  const completedCount = acceptedItems.filter((i) => i.isTaskCompleted).length;
  const pct =
    acceptedItems.length > 0
      ? Math.round((completedCount / acceptedItems.length) * 100)
      : 0;

  return {
    items: enriched,
    progress: {
      plannedTaskCount: taskItems.length,
      acceptedTaskCount: acceptedItems.length,
      completedPlannedCount: completedCount,
      completionPct: pct,
    },
  };
}
