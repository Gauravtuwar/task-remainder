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

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Task title is required.").max(180),
  description: z.string().max(2000).optional().default(""),
  notes: z.string().max(4000).optional().default(""),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  timezone: z.string().max(100).optional(),
  priority: z.enum(["low", "normal", "medium", "high", "urgent"]).default("medium"),
  categoryName: z.string().trim().min(1).max(50).default("Personal"),
  reminderOffsetMinutes: z.number().int().min(0).max(10080).nullable().optional(),
  isBreak: z.boolean().optional().default(false),
  attachmentName: z.string().max(255).nullable().optional(),
  attachmentUrl: z.string().max(2000).nullable().optional(),
  attachmentSize: z.number().int().min(0).nullable().optional(),
  attachmentType: z.string().max(120).nullable().optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional().default("easy"),
  verificationMethod: z
    .enum(["manual", "activity_timer", "attachment", "note"])
    .optional()
    .default("manual"),
  verificationNote: z.string().max(1000).optional().default(""),
  activityType: z
    .enum([
      "assignment",
      "document",
      "lecture",
      "course",
      "study_research",
      "coding",
      "project_presentation",
      "entertainment",
    ])
    .nullable()
    .optional(),
  targetDurationMinutes: z.number().int().min(1).max(600).nullable().optional(),
  recurrence: recurrenceInputSchema.nullable().optional(),
});

export const taskUpdateSchema = taskCreateSchema.partial().extend({
  status: z.enum(["pending", "completed", "skipped"]).optional(),
  verificationStatus: z.enum(["unverified", "verified"]).optional(),
  confirmCompletion: z.boolean().optional(),
  editScope: z.enum(["this_only", "this_and_future", "entire_series"]).optional(),
  occurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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
});

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  bio: z.string().max(500).optional(),
  timezone: z.string().max(100).optional(),
  locationLabel: z.string().max(120).optional(),
  avatarUrl: z.string().max(1000).nullable().optional(),
});

export const noteSchema = z.object({
  noteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(1).max(140),
  content: z.string().trim().min(1).max(8000),
  mood: z.string().max(40).optional().default("calm"),
  isPinned: z.boolean().optional().default(false),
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
