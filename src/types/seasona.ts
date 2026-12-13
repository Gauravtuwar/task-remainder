export type SeasonId = "summer" | "monsoon" | "winter" | "spring";
export type ThemeMode = "auto" | "manual";
export type SeasonCalendar = "auto" | "indian" | "northern" | "southern";
export type FontScale = "small" | "medium" | "large" | "xlarge";
export type SoundChoice =
  | "bell-song"
  | "soft-bell"
  | "morning-dew"
  | "winter-crystal"
  | "warm-breeze";

export type TaskPriority = "low" | "normal" | "medium" | "high" | "urgent";

export interface TaskHistoryRecord {
  id: string;
  userId: string;
  taskId: string;
  action: "created" | "edited" | "completed" | "reopened" | "skipped" | "snoozed" | "rescheduled";
  previousDate: string | null;
  previousStartTime: string | null;
  newDate: string | null;
  newStartTime: string | null;
  details: string;
  createdAt: string;
}

export interface TimeConflict {
  taskId: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
}

export interface StreakFineRecord {
  id: string;
  userId: string;
  amountInr: number;
  status: "recorded_local" | "paid_razorpay";
  paymentReference: string | null;
  frozenDate: string | null;
  createdAt: string;
}

export type TaskDifficulty = "easy" | "medium" | "hard";
export type TaskVerificationMethod =
  | "manual"
  | "activity_timer"
  | "attachment"
  | "note";
export type TaskVerificationStatus = "unverified" | "verified";
export type DigitalActivityType =
  | "assignment"
  | "document"
  | "lecture"
  | "course"
  | "study_research"
  | "coding"
  | "project_presentation"
  | "entertainment";

export interface UserStreakRecord {
  id: string;
  userId: string;
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string | null;
  isFrozen: boolean;
  frozenDate: string | null;
  recoveredDates: string[];
  protectedDates: string[];
  streakFreezesOwned: number;
  totalFinesPaidInr: number;
  unfreezeCount: number;
  completedTodayCount: number;
  todayDate: string;
  fineAmountInr: number;
  updatedAt: string;
}

export interface UserGemsRecord {
  userId: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  updatedAt: string;
}

export interface GemTransactionRecord {
  id: string;
  userId: string;
  delta: number;
  txType: "task_reward" | "activity_reward" | "streak_freeze_purchase" | "habit_bonus";
  sourceId: string | null;
  description: string;
  createdAt: string;
}

export interface DigitalActivitySessionRecord {
  id: string;
  userId: string;
  taskId: string | null;
  activityType: DigitalActivityType;
  title: string;
  sourceAppLabel: string;
  targetMinutes: number;
  elapsedSeconds: number;
  activeHeartbeatAt: string | null;
  status: "running" | "paused" | "completed";
  verificationMode: "timer" | "confirmation";
  gemsAwarded: number;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type HabitCategory =
  | "reading"
  | "exercise"
  | "studying"
  | "coding"
  | "meditation"
  | "other";

export interface HabitRecord {
  id: string;
  userId: string;
  title: string;
  category: HabitCategory;
  frequency: "daily" | "weekly";
  targetDaysPerWeek: number;
  reminderTime: string | null;
  isActive: boolean;
  completedToday: boolean;
  currentStreak: number;
  longestStreak: number;
  weeklyCompletions: number;
  monthlyCompletions: number;
  consistencyRate30d: number;
  recentDates: string[];
  createdAt: string;
  updatedAt: string;
}

export interface FriendLeaderboardEntry {
  userId: string;
  fullName: string;
  tasksCompleted: number;
  gemsEarned: number;
  currentStreak: number;
  habitsCompleted: number;
  score: number;
  rank: number;
  isCurrentUser: boolean;
  achievements: string[];
}

export interface FriendGroupRecord {
  id: string;
  ownerUserId: string;
  name: string;
  inviteCode: string;
  memberCount: number;
  myShareStats: boolean;
  createdAt: string;
}

export interface WeeklyProductivityReport {
  weekKey: string;
  rangeStart: string;
  rangeEnd: string;
  tasksCompleted: number;
  tasksRemaining: number;
  weeklyProductivityPct: number;
  gemsEarned: number;
  gemsSpent: number;
  currentStreak: number;
  longestStreak: number;
  habitsCompleted: number;
  habitConsistencyPct: number;
  dailyOverview: Array<{
    date: string;
    label: string;
    completed: number;
    total: number;
  }>;
  suggestions: string[];
  deliveryStatus?: string;
  sentAt?: string;
}
export type TaskStatus = "pending" | "completed" | "skipped";
export type TaskCategoryName =
  | "Personal"
  | "Study"
  | "Work"
  | "Health"
  | "Family"
  | "Shopping"
  | "Exercise"
  | "Other";

export type RecurrenceFrequency =
  | "daily"
  | "weekdays"
  | "weekends"
  | "weekly"
  | "monthly"
  | "yearly"
  | "custom";

export type RecurrenceEditScope = "this_only" | "this_and_future" | "entire_series";

export interface UserRecord {
  id: string;
  email: string;
  emailVerified: boolean;
  passwordHash: string | null;
  authProvider: "email" | "google";
  providerAccountId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileRecord {
  id: string;
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string;
  timezone: string;
  locationLabel: string;
  referralCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferencesRecord {
  id: string;
  userId: string;
  themeMode: ThemeMode;
  manualSeason: SeasonId;
  seasonCalendar: SeasonCalendar;
  easyMode: boolean;
  fontScale: FontScale;
  highContrast: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  soundChoice: SoundChoice;
  defaultReminderMinutes: number;
  desktopNotifications: boolean;
  morningSummaryEnabled: boolean;
  morningSummaryTime: string;
  eveningSummaryEnabled: boolean;
  eveningSummaryTime: string;
  weekStartsOn: number;
  showWeather: boolean;
  weatherLat: number | null;
  weatherLon: number | null;
  weeklyReportEnabled?: boolean;
  weeklyReportDay?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  userId: string;
  name: string;
  slug: string;
  color: string;
  icon: string;
  isDefault: boolean;
}

export interface RecurringRuleRecord {
  id: string;
  userId: string;
  frequency: RecurrenceFrequency;
  intervalValue: number;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  monthOfYear: number | null;
  endDate: string | null;
  countLimit: number | null;
  exceptions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
  id: string;
  userId: string;
  categoryId: string | null;
  categoryName: string;
  recurringRuleId: string | null;
  parentTaskId: string | null;
  title: string;
  description: string;
  notes: string;
  scheduledDate: string; // YYYY-MM-DD
  startTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  timezone: string;
  priority: TaskPriority;
  status: TaskStatus;
  completedAt: string | null;
  skippedAt: string | null;
  attachmentName: string | null;
  attachmentUrl: string | null;
  attachmentSize: number | null;
  attachmentType: string | null;
  googleEventId: string | null;
  isBreak: boolean;
  difficulty: TaskDifficulty;
  verificationMethod: TaskVerificationMethod;
  verificationStatus: TaskVerificationStatus;
  verificationNote: string;
  verifiedAt: string | null;
  rewardClaimed: boolean;
  activityType: DigitalActivityType | null;
  targetDurationMinutes: number | null;
  trackedSeconds: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  reminderOffsetMinutes?: number | null;
  recurringRule?: RecurringRuleRecord | null;
}

export interface ReminderRecord {
  id: string;
  userId: string;
  taskId: string;
  triggerAt: string;
  offsetMinutes: number;
  channel: "in_app" | "web_push" | "all";
  status: "scheduled" | "sent" | "snoozed" | "cancelled" | "acknowledged";
  snoozeCount: number;
  lastError: string | null;
  sentAt: string | null;
  acknowledgedAt: string | null;
  dedupeKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  reminderId: string | null;
  taskId: string | null;
  title: string;
  body: string;
  kind: "reminder" | "missed" | "summary" | "system";
  isRead: boolean;
  readAt: string | null;
  actionTaken: string | null;
  createdAt: string;
  task?: Pick<TaskRecord, "id" | "title" | "scheduledDate" | "startTime" | "status" | "priority" | "categoryName"> | null;
}

export interface DailyRoutineRecord {
  id: string;
  userId: string;
  period: "morning" | "afternoon" | "evening";
  title: string;
  timeSlot: string;
  durationMinutes: number;
  isActive: boolean;
  sortOrder: number;
  lastCompletedDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailyNoteRecord {
  id: string;
  userId: string;
  noteDate: string;
  title: string;
  content: string;
  mood: string;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarIntegrationRecord {
  id: string;
  userId: string;
  provider: "google" | "apple_ics";
  status: "connected" | "disconnected" | "error";
  externalCalendarId: string | null;
  icsFeedToken: string | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductivityRecord {
  id: string;
  userId: string;
  recordDate: string;
  tasksTotal: number;
  tasksCompleted: number;
  tasksOverdue: number;
  focusMinutes: number;
  updatedAt: string;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedSessionUser {
  id: string;
  email: string;
  emailVerified: boolean;
  authProvider: "email" | "google";
  profile: ProfileRecord;
  preferences: UserPreferencesRecord;
}
