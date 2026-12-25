export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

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
  created_at: string;
};
