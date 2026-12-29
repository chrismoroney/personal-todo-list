export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "biweekly" | "monthly" | "yearly";

/** A to-do waits until it's checked off. An event happens on its date and then is simply past. */
export type Kind = "task" | "event";

export type Label = { id: string; name: string; color: string; created_at: string };

export type Task = {
  id: string;
  kind: Kind; // an event always has a date, and no priority or completed_at
  title: string;
  notes: string;
  label_id: string | null;
  due: string | null; // YYYY-MM-DD, a local calendar date
  start_time: string | null; // HH:MM on a 24-hour clock, only with a due date
  end_time: string | null; // HH:MM, later than start_time
  priority: number; // 0 none, 1 low, 2 medium, 3 high
  repeat: Repeat;
  repeat_day: number | null;
  repeat_from: string | null;
  completed_at: string | null;
  /** Minutes before start_time that the iPhone app reminds you, 0 for at the time. Null goes by the app's own setting. */
  remind_before: number | null;
  /** Set on a busy time from the work calendar. One date of a repeating meeting ends in #20270106. */
  work_id: string | null;
  created_at: string;
};

/** The connected work calendar. Its link stays in the database and isn't sent back here. */
export type WorkCalendar = { name: string; all_day: boolean; checked_at: string; problem: string | null };
export type WorkSettings = { url?: string; name: string; all_day: boolean };
