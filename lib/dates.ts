import type { Repeat } from "./types.ts";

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
    else next = addDays(next, repeat === "weekly" ? 7 : 1);
  } while (next <= today || (repeat === "weekdays" && [0, 6].includes(toDate(next).getDay())));
  return next;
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
