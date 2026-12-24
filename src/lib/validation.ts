import { z } from "zod";

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  email: z.string().trim().email("Please enter a valid email address.").max(200),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128)
    .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
    .regex(/[a-z]/, "Password must include at least one lowercase letter.")
    .regex(/\d/, "Password must include at least one number.")
    .regex(/[\W_]/, "Password must include at least one special character."),
  confirmPassword: z.string(),
  acceptTerms: z.literal(true, {
    message: "You must agree to the Terms and Privacy Policy.",
  }),
  timezone: z.string().max(100).optional(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
  rememberMe: z.boolean().optional().default(false),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, "Invalid reset token."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128)
    .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
    .regex(/[a-z]/, "Password must include at least one lowercase letter.")
    .regex(/\d/, "Password must include at least one number.")
    .regex(/[\W_]/, "Password must include at least one special character."),
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(128)
    .regex(/[A-Z]/, "Include an uppercase letter.")
    .regex(/[a-z]/, "Include a lowercase letter.")
    .regex(/\d/, "Include a number.")
    .regex(/[\W_]/, "Include a special character."),
  confirmPassword: z.string(),
}).refine((d) => d.newPassword === d.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export const recurrenceInputSchema = z.object({
  frequency: z.enum(["daily", "weekdays", "weekends", "weekly", "monthly", "yearly", "custom"]),
  intervalValue: z.number().int().min(1).max(365).default(1),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional().default([]),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  monthOfYear: z.number().int().min(1).max(12).nullable().optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  countLimit: z.number().int().min(1).max(500).nullable().optional(),
});

const activityTypeEnum = z.enum([
  "assignment",
  "document",
  "lecture",
  "course",
  "study_research",
  "coding",
  "project_presentation",
  "entertainment",
]);

const safeAttachmentUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (val) =>
      /^\/api\/attachments\/[A-Za-z0-9._-]+$/.test(val) ||
      /^https:\/\/[^\s<>"'`]+$/i.test(val),
    "Attachment URL must be a valid uploaded attachment path or HTTPS URL.",
  );

const safeAvatarUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (val) =>
      /^\/(?!\/)[^\s<>"'`]+$/.test(val) ||
      /^https:\/\/[^\s<>"'`]+$/i.test(val),
    "Avatar URL must be a valid HTTPS or relative image path.",
  );

const taskBaseShape = {
  title: z.string().trim().min(1, "Task title is required.").max(180),
  description: z.string().max(2000),
  notes: z.string().max(4000),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  timezone: z.string().max(100),
  priority: z.enum(["low", "normal", "medium", "high", "urgent"]),
  categoryName: z.string().trim().min(1).max(50),
  reminderOffsetMinutes: z.number().int().min(0).max(10080).nullable(),
  isBreak: z.boolean(),
  attachmentName: z.string().max(255).nullable(),
  attachmentUrl: safeAttachmentUrlSchema.nullable(),
  attachmentSize: z.number().int().min(0).nullable(),
  attachmentType: z.string().max(120).nullable(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  verificationMethod: z.enum(["manual", "activity_timer", "attachment", "note"]),
  verificationNote: z.string().max(1000),
  activityType: activityTypeEnum.nullable(),
  targetDurationMinutes: z.number().int().min(1).max(600).nullable(),
  recurrence: recurrenceInputSchema.nullable(),
};

export const taskCreateSchema = z.object({
  title: taskBaseShape.title,
  description: taskBaseShape.description.optional().default(""),
  notes: taskBaseShape.notes.optional().default(""),
  scheduledDate: taskBaseShape.scheduledDate,
  startTime: taskBaseShape.startTime.optional(),
  endTime: taskBaseShape.endTime.optional(),
  timezone: taskBaseShape.timezone.optional(),
  priority: taskBaseShape.priority.default("medium"),
  categoryName: taskBaseShape.categoryName.default("Personal"),
  reminderOffsetMinutes: taskBaseShape.reminderOffsetMinutes.optional(),
  isBreak: taskBaseShape.isBreak.optional().default(false),
  attachmentName: taskBaseShape.attachmentName.optional(),
  attachmentUrl: taskBaseShape.attachmentUrl.optional(),
  attachmentSize: taskBaseShape.attachmentSize.optional(),
  attachmentType: taskBaseShape.attachmentType.optional(),
  difficulty: taskBaseShape.difficulty.optional().default("easy"),
  verificationMethod: taskBaseShape.verificationMethod.optional().default("manual"),
  verificationNote: taskBaseShape.verificationNote.optional().default(""),
  activityType: taskBaseShape.activityType.optional(),
  targetDurationMinutes: taskBaseShape.targetDurationMinutes.optional(),
  recurrence: taskBaseShape.recurrence.optional(),
});

// Partial update schema MUST NOT apply creation defaults to omitted PATCH fields
export const taskUpdateSchema = z
  .object(taskBaseShape)
  .partial()
  .extend({
    status: z.enum(["pending", "completed", "skipped"]).optional(),
    verificationStatus: z.enum(["unverified", "verified"]).optional(),
    confirmCompletion: z.boolean().optional(),
    editScope: z.enum(["this_only", "this_and_future", "entire_series"]).optional(),
    occurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    expectedUpdatedAt: z.string().max(64).optional(),
  });

export const reminderActionSchema = z.object({
  action: z.enum([
    "complete",
    "snooze_5",
    "snooze_15",
    "snooze_30",
    "tomorrow",
    "reschedule",
    "skip",
  ]),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
});

export const preferencesUpdateSchema = z.object({
  themeMode: z.enum(["auto", "manual"]).optional(),
  manualSeason: z.enum(["summer", "monsoon", "winter", "spring"]).optional(),
  seasonCalendar: z.enum(["auto", "indian", "northern", "southern"]).optional(),
  easyMode: z.boolean().optional(),
  fontScale: z.enum(["small", "medium", "large", "xlarge"]).optional(),
  highContrast: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  soundVolume: z.number().int().min(0).max(100).optional(),
  soundChoice: z
    .enum(["bell-song", "soft-bell", "morning-dew", "winter-crystal", "warm-breeze"])
    .optional(),
  defaultReminderMinutes: z.number().int().min(0).max(10080).optional(),
  desktopNotifications: z.boolean().optional(),
  morningSummaryEnabled: z.boolean().optional(),
  morningSummaryTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  eveningSummaryEnabled: z.boolean().optional(),
  eveningSummaryTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
  showWeather: z.boolean().optional(),
  weatherLat: z.number().min(-90).max(90).nullable().optional(),
  weatherLon: z.number().min(-180).max(180).nullable().optional(),
  weeklyReportEnabled: z.boolean().optional(),
  weeklyReportDay: z.number().int().min(0).max(6).optional(),
  language: z.enum(["en", "hi", "mr"]).optional(),
  notificationSettings: z
    .object({
      categories: z
        .object({
          tasks: z.boolean().optional(),
          habits: z.boolean().optional(),
          streaks: z.boolean().optional(),
          planner: z.boolean().optional(),
          calendar: z.boolean().optional(),
          alarms: z.boolean().optional(),
        })
        .optional(),
      quietHoursEnabled: z.boolean().optional(),
      quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
      quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
      hideSensitiveOnLockScreen: z.boolean().optional(),
    })
    .optional(),
});

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  bio: z.string().max(500).optional(),
  timezone: z.string().max(100).optional(),
  locationLabel: z.string().max(120).optional(),
  avatarUrl: safeAvatarUrlSchema.nullable().optional(),
});

export const noteSchema = z.object({
  noteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(1).max(140),
  content: z.string().trim().min(1).max(8000),
  mood: z.string().max(40).optional().default("calm"),
  isPinned: z.boolean().optional().default(false),
});

export const notePatchSchema = noteSchema.partial();

export const friendGroupMembershipPatchSchema = z.object({
  leave: z.boolean().optional(),
  shareStats: z.boolean().optional(),
});

export const routineSchema = z.object({
  period: z.enum(["morning", "afternoon", "evening"]),
  title: z.string().trim().min(1).max(140),
  timeSlot: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(1).max(480).default(15),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(0),
});

export const activityCreateSchema = z.object({
  taskId: z.string().nullable().optional(),
  activityType: z.enum([
    "assignment",
    "document",
    "lecture",
    "course",
    "study_research",
    "coding",
    "project_presentation",
    "entertainment",
  ]),
  title: z.string().trim().min(1).max(180),
  sourceAppLabel: z.string().trim().max(120).optional().default(""),
  targetMinutes: z.number().int().min(1).max(600).optional().default(15),
  verificationMode: z.enum(["timer", "confirmation"]).optional().default("timer"),
});

export const activityActionSchema = z.object({
  action: z.enum(["heartbeat", "pause", "resume", "complete"]),
  elapsedDeltaSeconds: z.number().int().min(0).max(90).optional(),
  windowFocused: z.boolean().optional(),
  confirmCompletion: z.boolean().optional(),
});

export const habitCreateSchema = z.object({
  title: z.string().trim().min(1, "Habit title is required.").max(140),
  category: z
    .enum(["reading", "exercise", "studying", "coding", "meditation", "other"])
    .optional()
    .default("other"),
  frequency: z.enum(["daily", "weekly"]).optional().default("daily"),
  targetDaysPerWeek: z.number().int().min(1).max(7).optional().default(7),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
});

export const friendGroupCreateSchema = z.object({
  name: z.string().trim().min(2, "Group name must be at least 2 characters.").max(80),
});

export const friendGroupJoinSchema = z.object({
  code: z.string().trim().min(4).max(40),
});

export const assistantQuerySchema = z.object({
  message: z.string().trim().min(1).max(600),
  timezone: z.string().max(100).optional(),
});

export const dailyPlanGenerateSchema = z
  .object({
    action: z.enum(["generate", "regenerate"]).optional().default("generate"),
    planDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format.").optional(),
    timezone: z.string().max(100).optional(),
    availableStartTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format.")
      .optional(),
    availableEndTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format.")
      .optional(),
    maxTasks: z.number().int().min(1).max(16).optional(),
  })
  .refine(
    (d) =>
      !d.availableStartTime ||
      !d.availableEndTime ||
      d.availableEndTime > d.availableStartTime,
    {
      message: "Availability end time must be after start time.",
      path: ["availableEndTime"],
    },
  );

const dailyPlanItemPatchSchema = z.object({
  itemId: z.string().trim().min(1).max(120),
  plannedStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format."),
  plannedEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format."),
  orderIndex: z.number().int().min(0).max(100),
  accepted: z.boolean(),
});

const dailyPlanPostponePatchSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  accepted: z.boolean(),
});

export const dailyPlanPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_draft"),
    planDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format.").optional(),
    timezone: z.string().max(100).optional(),
    items: z.array(dailyPlanItemPatchSchema).max(60),
    postponeSuggestions: z.array(dailyPlanPostponePatchSchema).max(30).optional(),
  }),
  z.object({
    action: z.literal("apply_plan"),
    planDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format.").optional(),
    timezone: z.string().max(100).optional(),
    confirmApply: z.literal(true, {
      message: "Confirmation is required before updating your task schedule.",
    }),
    items: z.array(dailyPlanItemPatchSchema).max(60).optional(),
    postponeSuggestions: z.array(dailyPlanPostponePatchSchema).max(30).optional(),
  }),
]);

export const alarmRepeatTypeEnum = z.enum(["once", "daily", "weekdays", "weekends", "custom"]);
export const alarmRingtoneEnum = z.enum([
  "default",
  "bell-tower",
  "rooster-morning",
  "crystal-chime",
  "gentle-breeze",
  "custom",
]);

export const alarmCreateSchema = z
  .object({
    title: z.string().trim().min(1, "Alarm title is required.").max(140),
    description: z.string().max(1000).optional().default(""),
    alarmTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format."),
    alarmDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format.")
      .nullable()
      .optional(),
    timezone: z.string().max(100).optional(),
    repeatType: alarmRepeatTypeEnum.optional().default("once"),
    repeatDays: z.array(z.number().int().min(0).max(6)).max(7).optional().default([]),
    ringtone: alarmRingtoneEnum.optional().default("default"),
    customRingtoneUrl: safeAttachmentUrlSchema.nullable().optional(),
    customRingtoneName: z.string().max(200).nullable().optional(),
    vibrationEnabled: z.boolean().optional().default(true),
    isEnabled: z.boolean().optional().default(true),
    associatedTaskId: z.string().max(120).nullable().optional(),
  })
  .refine(
    (d) => d.repeatType !== "custom" || (d.repeatDays && d.repeatDays.length > 0),
    {
      message: "Select at least one weekday for a custom repeating alarm.",
      path: ["repeatDays"],
    },
  )
  .refine(
    (d) => d.ringtone !== "custom" || Boolean(d.customRingtoneUrl?.trim()),
    {
      message: "Upload an audio file (.mp3, .wav, .m4a, .aac, or .ogg) for Custom Uploaded Audio.",
      path: ["customRingtoneUrl"],
    },
  );

export const alarmPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(140).optional(),
    description: z.string().max(1000).optional(),
    alarmTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm format.")
      .optional(),
    alarmDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format.")
      .nullable()
      .optional(),
    timezone: z.string().max(100).optional(),
    repeatType: alarmRepeatTypeEnum.optional(),
    repeatDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    ringtone: alarmRingtoneEnum.optional(),
    customRingtoneUrl: safeAttachmentUrlSchema.nullable().optional(),
    customRingtoneName: z.string().max(200).nullable().optional(),
    vibrationEnabled: z.boolean().optional(),
    isEnabled: z.boolean().optional(),
    associatedTaskId: z.string().max(120).nullable().optional(),
  })
  .refine(
    (d) => d.repeatType !== "custom" || !d.repeatDays || d.repeatDays.length > 0,
    {
      message: "Select at least one weekday for a custom repeating alarm.",
      path: ["repeatDays"],
    },
  );

export const alarmActionSchema = z.object({
  action: z.enum(["snooze_5", "snooze_10", "dismiss", "ring"]),
  occurrenceKey: z.string().max(80).optional(),
});
