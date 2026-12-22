import crypto from "node:crypto";
import { dbBool, dbGet, dbRun } from "./client";
import { getTodayDateString } from "../dates";
import {
  computePlanProgress,
  generateIntelligentDailyPlan,
  timeToMinutes,
} from "../planner";
import { getTaskStatusesByIds, listTasks, updateTaskById } from "./repository";
import type {
  DailyPlanConflict,
  DailyPlanPostponeSuggestion,
  DailyPlanRecord,
  DailyPlanRecommendations,
  DailyPlanScheduleItem,
  TaskRecord,
} from "@/types/seasona";

interface StoredPlanPayload {
  items: DailyPlanScheduleItem[];
  conflicts: DailyPlanConflict[];
  postponeSuggestions: DailyPlanPostponeSuggestion[];
  recommendations: DailyPlanRecommendations;
}

function nowIso(): string {
  return new Date().toISOString();
}

async function hydratePlanRow(
  userId: string,
  row: Record<string, unknown>,
): Promise<DailyPlanRecord> {
  const parsed = JSON.parse(String(row.plan_json || "{}")) as Partial<StoredPlanPayload>;
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const taskIds = rawItems
    .filter((i) => i.kind === "task" && i.taskId)
    .map((i) => String(i.taskId));
  const statusMap = await getTaskStatusesByIds(userId, taskIds);
  const tasksById = new Map<string, TaskRecord>();
  for (const [id, status] of statusMap.entries()) {
    tasksById.set(id, { status } as TaskRecord);
  }

  const { items, progress } = computePlanProgress(rawItems, tasksById);

  return {
    id: String(row.id),
    userId: String(row.user_id),
    planDate: String(row.plan_date),
    availableStartTime: String(row.available_start_time || "09:00"),
    availableEndTime: String(row.available_end_time || "21:00"),
    status: row.status === "accepted" ? "accepted" : "draft",
    usedExternalAi: Boolean(row.used_external_ai),
    items,
    conflicts: Array.isArray(parsed.conflicts) ? parsed.conflicts : [],
    postponeSuggestions: Array.isArray(parsed.postponeSuggestions)
      ? parsed.postponeSuggestions
      : [],
    recommendations: parsed.recommendations || {
      startFirstTaskId: null,
      startFirstTitle: null,
      urgentTaskIds: [],
      urgentSummary: "",
      postponeSummary: "",
      productivityTip: "",
      realisticTargetCount: 0,
      totalEstimatedMinutes: 0,
      availableMinutes: 0,
    },
    progress,
    appliedAt: row.applied_at ? String(row.applied_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function getSavedDailyPlan(
  userId: string,
  planDate: string,
  _timezone = "UTC",
): Promise<DailyPlanRecord | null> {
  void _timezone;
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM daily_plans WHERE user_id = ? AND plan_date = ?",
    userId,
    planDate,
  );
  if (!row) return null;
  return hydratePlanRow(userId, row);
}

export async function generateAndSaveDailyPlan(
  userId: string,
  options: {
    planDate?: string;
    timezone?: string;
    availableStartTime?: string;
    availableEndTime?: string;
    maxTasks?: number;
    now?: Date;
  } = {},
): Promise<DailyPlanRecord> {
  const tz = options.timezone || "UTC";
  const now = options.now ?? new Date();
  const planDate = options.planDate || getTodayDateString(tz, now);

  const tasks = await listTasks(userId, { filter: "pending", timezone: tz });
  const generated = await generateIntelligentDailyPlan({
    planDate,
    timezone: tz,
    tasks,
    availableStartTime: options.availableStartTime,
    availableEndTime: options.availableEndTime,
    maxTasks: options.maxTasks,
    now,
  });

  const payloadJson = JSON.stringify({
    items: generated.items,
    conflicts: generated.conflicts,
    postponeSuggestions: generated.postponeSuggestions,
    recommendations: generated.recommendations,
  } satisfies StoredPlanPayload);

  const existing = await dbGet<{ id: string }>(
    "SELECT id FROM daily_plans WHERE user_id = ? AND plan_date = ?",
    userId,
    generated.planDate,
  );
  const ts = nowIso();
  const planId = existing?.id || crypto.randomUUID();

  if (existing) {
    await dbRun(
      `UPDATE daily_plans
       SET available_start_time = ?,
           available_end_time = ?,
           status = 'draft',
           used_external_ai = ?,
           plan_json = ?,
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
      generated.availableStartTime,
      generated.availableEndTime,
      dbBool(generated.usedExternalAi),
      payloadJson,
      ts,
      planId,
      userId,
    );
  } else {
    await dbRun(
      `INSERT INTO daily_plans
       (id, user_id, plan_date, available_start_time, available_end_time, status, used_external_ai, plan_json, applied_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, NULL, ?, ?)`,
      planId,
      userId,
      generated.planDate,
      generated.availableStartTime,
      generated.availableEndTime,
      dbBool(generated.usedExternalAi),
      payloadJson,
      ts,
      ts,
    );
  }

  const saved = await getSavedDailyPlan(userId, generated.planDate, tz);
  return saved!;
}

export class PlannerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlannerValidationError";
  }
}

function mergeDraftEdits(
  current: DailyPlanRecord,
  patch: {
    items?: Array<{
      itemId: string;
      plannedStartTime: string;
      plannedEndTime: string;
      orderIndex: number;
      accepted: boolean;
    }>;
    postponeSuggestions?: Array<{
      taskId: string;
      accepted: boolean;
    }>;
  },
): StoredPlanPayload {
  const itemEdits = new Map((patch.items || []).map((i) => [i.itemId, i]));
  const updatedItems = current.items
    .map((existingItem) => {
      const edit = itemEdits.get(existingItem.itemId);
      if (!edit) return existingItem;
      const startMin = timeToMinutes(edit.plannedStartTime);
      const endMin = timeToMinutes(edit.plannedEndTime);
      if (endMin <= startMin) {
        throw new PlannerValidationError(
          `End time (${edit.plannedEndTime}) must be after start time (${edit.plannedStartTime}) for "${existingItem.title}".`,
        );
      }
      return {
        ...existingItem,
        plannedStartTime: edit.plannedStartTime,
        plannedEndTime: edit.plannedEndTime,
        durationMinutes: endMin - startMin,
        orderIndex: edit.orderIndex,
        accepted: edit.accepted,
      };
    })
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((it, idx) => ({ ...it, orderIndex: idx }));

  const postponeMap = new Map(
    (patch.postponeSuggestions || []).map((p) => [p.taskId, p.accepted]),
  );
  const updatedPostpone = current.postponeSuggestions.map((p) =>
    postponeMap.has(p.taskId) ? { ...p, accepted: postponeMap.get(p.taskId)! } : p,
  );

  return {
    items: updatedItems,
    conflicts: current.conflicts,
    postponeSuggestions: updatedPostpone,
    recommendations: current.recommendations,
  };
}

export async function updateDailyPlanDraft(
  userId: string,
  planDate: string,
  timezone: string,
  patch: {
    items: Array<{
      itemId: string;
      plannedStartTime: string;
      plannedEndTime: string;
      orderIndex: number;
      accepted: boolean;
    }>;
    postponeSuggestions?: Array<{
      taskId: string;
      accepted: boolean;
    }>;
  },
): Promise<DailyPlanRecord | null> {
  const existing = await getSavedDailyPlan(userId, planDate, timezone);
  if (!existing) return null;

  const merged = mergeDraftEdits(existing, patch);
  const ts = nowIso();

  await dbRun(
    `UPDATE daily_plans
     SET status = 'draft', plan_json = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    JSON.stringify(merged),
    ts,
    existing.id,
    userId,
  );

  return getSavedDailyPlan(userId, planDate, timezone);
}

export async function applyAcceptedDailyPlan(
  userId: string,
  planDate: string,
  timezone: string,
  patch?: {
    items?: Array<{
      itemId: string;
      plannedStartTime: string;
      plannedEndTime: string;
      orderIndex: number;
      accepted: boolean;
    }>;
    postponeSuggestions?: Array<{
      taskId: string;
      accepted: boolean;
    }>;
  },
): Promise<{
  plan: DailyPlanRecord;
  updatedTaskIds: string[];
  postponedTaskIds: string[];
} | null> {
  const existing = await getSavedDailyPlan(userId, planDate, timezone);
  if (!existing) return null;

  const merged = patch ? mergeDraftEdits(existing, patch) : {
    items: existing.items,
    conflicts: existing.conflicts,
    postponeSuggestions: existing.postponeSuggestions,
    recommendations: existing.recommendations,
  };

  const updatedTaskIds: string[] = [];
  const postponedTaskIds: string[] = [];

  // Apply ONLY user-accepted task items in bounded batches; never delete tasks or mutate priority/difficulty
  const acceptedItems = merged.items.filter(
    (item) => item.kind === "task" && Boolean(item.taskId) && item.accepted,
  );
  for (let i = 0; i < acceptedItems.length; i += 4) {
    const chunk = acceptedItems.slice(i, i + 4);
    const results = await Promise.all(
      chunk.map((item) =>
        updateTaskById(userId, item.taskId!, {
          scheduledDate: planDate,
          startTime: item.plannedStartTime,
          endTime: item.plannedEndTime,
          editScope: "this_only",
        }),
      ),
    );
    for (const updated of results) {
      if (updated) updatedTaskIds.push(updated.id);
    }
  }

  const acceptedPostpones = merged.postponeSuggestions.filter((s) => s.accepted);
  for (let i = 0; i < acceptedPostpones.length; i += 4) {
    const chunk = acceptedPostpones.slice(i, i + 4);
    const results = await Promise.all(
      chunk.map((suggestion) =>
        updateTaskById(userId, suggestion.taskId, {
          scheduledDate: suggestion.recommendedDate,
          startTime: null,
          endTime: null,
          editScope: "this_only",
        }),
      ),
    );
    for (const updated of results) {
      if (updated) postponedTaskIds.push(updated.id);
    }
  }

  const ts = nowIso();
  await dbRun(
    `UPDATE daily_plans
     SET status = 'accepted', plan_json = ?, applied_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    JSON.stringify(merged),
    ts,
    ts,
    existing.id,
    userId,
  );

  const plan = (await getSavedDailyPlan(userId, planDate, timezone))!;
  return { plan, updatedTaskIds, postponedTaskIds };
}
