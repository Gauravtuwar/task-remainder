import type { TaskCategoryName, TaskPriority } from "@/types/seasona";

export interface TaskTemplate {
  id: string;
  group: "Students" | "Office Workers" | "Personal Routines" | "Household Activities";
  title: string;
  description: string;
  categoryName: TaskCategoryName;
  priority: TaskPriority;
  startTime: string;
  endTime: string;
  isBreak?: boolean;
}

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    id: "student-study",
    group: "Students",
    title: "Focused Study Session",
    description: "Review notes, practice key concepts, and summarize today's chapter.",
    categoryName: "Study",
    priority: "high",
    startTime: "19:00",
    endTime: "20:00",
  },
  {
    id: "student-assignment",
    group: "Students",
    title: "Assignment & Homework Check",
    description: "Check upcoming deadlines and complete one priority deliverable.",
    categoryName: "Study",
    priority: "normal",
    startTime: "17:00",
    endTime: "17:45",
  },
  {
    id: "office-planning",
    group: "Office Workers",
    title: "Morning Priorities & Inbox Review",
    description: "Identify top 3 outcomes for the workday before checking messages.",
    categoryName: "Work",
    priority: "high",
    startTime: "09:15",
    endTime: "09:45",
  },
  {
    id: "office-break",
    group: "Office Workers",
    title: "Stretch & Eye Rest Break",
    description: "Step away from screens, hydrate, and stretch shoulders.",
    categoryName: "Health",
    priority: "normal",
    startTime: "15:00",
    endTime: "15:15",
    isBreak: true,
  },
  {
    id: "personal-water",
    group: "Personal Routines",
    title: "Morning Hydration & Sunlight",
    description: "Drink a full glass of water and enjoy 10 minutes of fresh air.",
    categoryName: "Health",
    priority: "normal",
    startTime: "07:30",
    endTime: "07:45",
  },
  {
    id: "personal-walk",
    group: "Personal Routines",
    title: "Evening Walk",
    description: "Calm 30-minute walk to unwind and clear your mind.",
    categoryName: "Exercise",
    priority: "normal",
    startTime: "18:00",
    endTime: "18:30",
  },
  {
    id: "household-groceries",
    group: "Household Activities",
    title: "Fresh Groceries & Essentials",
    description: "Pick up seasonal fruits, vegetables, and household staples.",
    categoryName: "Shopping",
    priority: "normal",
    startTime: "11:00",
    endTime: "11:45",
  },
  {
    id: "household-bills",
    group: "Household Activities",
    title: "Monthly Utility & Bill Check",
    description: "Review electricity, water, and internet statements calmly.",
    categoryName: "Family",
    priority: "high",
    startTime: "10:00",
    endTime: "10:30",
  },
];
