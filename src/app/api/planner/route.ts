import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { getTodayDateString, isValidTimeZone } from "@/lib/dates";
import {
  applyAcceptedDailyPlan,
  generateAndSaveDailyPlan,
  getSavedDailyPlan,
  PlannerValidationError,
  updateDailyPlanDraft,
} from "@/lib/db/planner-repo";
import { checkRateLimitPersistent } from "@/lib/rate-limit";
import {
  dailyPlanGenerateSchema,
  dailyPlanPatchSchema,
} from "@/lib/validation";

function resolveUserTimezone(profileTz: string, requestedTz?: string): string {
  if (profileTz && profileTz !== "UTC" && isValidTimeZone(profileTz)) {
    return profileTz;
  }
  if (requestedTz && isValidTimeZone(requestedTz)) {
    return requestedTz;
  }
  return profileTz && isValidTimeZone(profileTz) ? profileTz : "UTC";
}

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const reqDate = url.searchParams.get("date");
  const reqTz = url.searchParams.get("tz") || undefined;
  if (reqDate && !/^\d{4}-\d{2}-\d{2}$/.test(reqDate)) {
    return jsonError("Invalid plan date format. Expected YYYY-MM-DD.", 400);
  }

  const tz = resolveUserTimezone(auth.user.profile.timezone, reqTz);
  const planDate = reqDate || getTodayDateString(tz);

  const plan = await getSavedDailyPlan(auth.user.id, planDate, tz);
  return NextResponse.json({ plan, planDate, timezone: tz });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const rate = await checkRateLimitPersistent(
    `ai_plan:${auth.user.id}`,
    15,
    60_000,
  );
  if (!rate.allowed) {
    return jsonError(
      `Too many plan generation requests. Please wait ${rate.retryAfterSeconds} seconds.`,
      429,
    );
  }

  let body: unknown = {};
  try {
    const raw = await request.text();
    body = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return jsonError("Invalid JSON payload.", 400);
  }

  const parsed = dailyPlanGenerateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || "Invalid planner generation options.",
      400,
    );
  }

  const tz = resolveUserTimezone(auth.user.profile.timezone, parsed.data.timezone);

  try {
    const plan = await generateAndSaveDailyPlan(auth.user.id, {
      planDate: parsed.data.planDate,
      timezone: tz,
      availableStartTime: parsed.data.availableStartTime,
      availableEndTime: parsed.data.availableEndTime,
      maxTasks: parsed.data.maxTasks,
    });
    return NextResponse.json({
      plan,
      message:
        parsed.data.action === "regenerate"
          ? "Daily plan regenerated without altering your existing tasks."
          : "AI Daily Plan generated.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Planner generation failed";
    console.error(`[TASKER Planner POST Error] ${msg}`);
    return jsonError("Unable to generate daily plan right now. Please try again.", 500);
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON payload.", 400);
  }

  const parsed = dailyPlanPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || "Invalid planner update.",
      400,
    );
  }

  const tz = resolveUserTimezone(auth.user.profile.timezone, parsed.data.timezone);
  const planDate = parsed.data.planDate || getTodayDateString(tz);

  try {
    if (parsed.data.action === "update_draft") {
      const plan = await updateDailyPlanDraft(auth.user.id, planDate, tz, {
        items: parsed.data.items,
        postponeSuggestions: parsed.data.postponeSuggestions,
      });
      if (!plan) {
        return jsonError("No daily plan found for this date. Generate a plan first.", 404);
      }
      return NextResponse.json({
        plan,
        message: "Schedule draft updated.",
      });
    }

    const applied = await applyAcceptedDailyPlan(auth.user.id, planDate, tz, {
      items: parsed.data.items,
      postponeSuggestions: parsed.data.postponeSuggestions,
    });
    if (!applied) {
      return jsonError("No daily plan found for this date. Generate a plan first.", 404);
    }
    return NextResponse.json({
      plan: applied.plan,
      updatedTaskCount: applied.updatedTaskIds.length,
      postponedTaskCount: applied.postponedTaskIds.length,
      message: `Applied ${applied.updatedTaskIds.length} scheduled task${
        applied.updatedTaskIds.length === 1 ? "" : "s"
      }${
        applied.postponedTaskIds.length > 0
          ? ` and postponed ${applied.postponedTaskIds.length}`
          : ""
      }.`,
    });
  } catch (err) {
    if (err instanceof PlannerValidationError) {
      return jsonError(err.message, 400);
    }
    const msg = err instanceof Error ? err.message : "Planner update failed";
    console.error(`[TASKER Planner PATCH Error] ${msg}`);
    return jsonError("Unable to save plan changes right now.", 500);
  }
}
