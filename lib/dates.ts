import type { Repeat, Task } from "./types.ts";

// Dates are plain YYYY-MM-DD strings in the person's own time zone, so they compare as text.
const pad = (n: number) => String(n).padStart(2, "0");

export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function toDate(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number) {
  const d = toDate(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
}

export const isRealDay = (day: string) => /^\d{4}-\d\d-\d\d$/.test(day) && toDay(toDate(day)) === day;

function addMonths(day: string, n: number, anchor: number) {
  const d = toDate(day);
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return toDay(new Date(d.getFullYear(), d.getMonth() + n, Math.min(anchor, last)));
}

/** The next date a repeating task falls on, always after today so missed days don't pile up. */
export function nextDue(due: string, repeat: Repeat, today: string, anchor: number | null) {
  if (repeat === "none") return null;
  let next = due;
  do {
    if (repeat === "monthly" || repeat === "yearly")
      next = addMonths(next, repeat === "yearly" ? 12 : 1, anchor ?? toDate(due).getDate());
    else next = addDays(next, repeat === "weekly" ? 7 : repeat === "biweekly" ? 14 : 1);
  } while (next <= today || (repeat === "weekdays" && [0, 6].includes(toDate(next).getDay())));
  return next;
}

type Schedule = Pick<Task, "due" | "repeat" | "repeat_day">;

/** The day of the month that a monthly or yearly repeat keeps to, even if it never saved one. */
const anchorOf = ({ due, repeat, repeat_day }: Schedule) =>
  due && (repeat === "monthly" || repeat === "yearly") ? repeat_day ?? toDate(due).getDate() : repeat_day;

/**
 * Moves a repeating to-do to its next date without finishing it. `skipped` is its new date and `original` puts it back.
 * Null if it doesn't repeat.
 */
export function skipOnce(task: Schedule, today: string) {
  const repeat_day = anchorOf(task);
  const due = task.due && nextDue(task.due, task.repeat, today, repeat_day);
  return due ? { skipped: { due, repeat_day }, original: { due: task.due, repeat_day: task.repeat_day } } : null;
}

/**
 * Moves a to-do to a day, today or later. `moved` is its new schedule and `original` puts it back.
 * Repeats count from the due date, so a new date can shift them, such as from Mondays to Thursdays, or pass over some.
 * When it would, the moved to-do stops repeating, and `next` is where a copy carries on from:
 * the date that would have come next anyway. Moving it onto that date leaves one to-do there, not two.
 */
export function moveTo({ due, repeat, repeat_day }: Schedule, day: string, today: string): { moved: Schedule; original: Schedule; next: Schedule | null } {
  const original = { due, repeat, repeat_day };
  const anchor = anchorOf(original);
  const next = due && nextDue(due, repeat, today, anchor);
  if (!next || next === day || next === nextDue(day, repeat, today, anchor)) return { moved: { due: day, repeat, repeat_day: anchor }, original, next: null };
  return { moved: { due: day, repeat: "none", repeat_day: null }, original, next: { due: next, repeat, repeat_day: anchor } };
}

/** The quick choices for moving a to-do, without any that are its current date. */
export function moveChoices(due: string | null, today: string) {
  const weekday = toDate(today).getDay();
  return [
    { name: "Today", day: today },
    { name: "Tomorrow", day: addDays(today, 1) },
    { name: "This weekend", day: weekday === 0 ? today : addDays(today, 6 - weekday) },
    { name: "Next week", day: addDays(today, (8 - weekday) % 7 || 7) },
  ].filter((c) => c.day !== due);
}

/** Days from `from` to `to` that a repeating task will fall on after its current date. */
export function comingRepeats(due: string, repeat: Repeat, today: string, anchor: number | null, from: string, to: string) {
  const days: string[] = [];
  const day = anchor ?? toDate(due).getDate();
  let next = nextDue(due, repeat, today, day);
  while (next && next <= to) {
    if (next >= from) days.push(next);
    next = nextDue(next, repeat, today, day);
  }
  return days;
}

/** Every day from `from` to `to` that an event falls on. Unlike a to-do, it repeats whether or not anyone checks it off. */
export function eventDays(due: string, repeat: Repeat, anchor: number | null, from: string, to: string) {
  const first = due >= from && due <= to ? [due] : [];
  return [...first, ...comingRepeats(due, repeat, due, anchor, from, to)];
}

/** The first day from `from` on that an event falls on, or null if it's over. */
export function nextEventDay(due: string, repeat: Repeat, anchor: number | null, from: string) {
  return due >= from ? due : nextDue(due, repeat, addDays(from, -1), anchor);
}

/** The Sunday-to-Saturday week that holds a day. */
export function weekOf(day: string) {
  const start = addDays(day, -toDate(day).getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The first of the month, n months from a day. */
export function shiftMonth(day: string, n: number) {
  const d = toDate(day);
  return toDay(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

/** Every day in the weeks that a day's month touches. */
export function monthWeeks(day: string) {
  const last = addDays(shiftMonth(day, 1), -1);
  const days: string[] = [];
  for (let d = weekOf(shiftMonth(day, 0))[0]; d <= last; d = addDays(d, 7)) days.push(...weekOf(d));
  return days;
}

/** "14:30" as the person's own clock shows it, such as 2:30 PM. */
function friendlyClock(time: string) {
  const [h, m] = time.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function friendlyTime(start: string, end?: string | null) {
  return end ? `${friendlyClock(start)} – ${friendlyClock(end)}` : friendlyClock(start);
}

export function friendlyDay(day: string, today: string) {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  if (day === addDays(today, -1)) return "Yesterday";
  const d = toDate(day);
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  });
}
