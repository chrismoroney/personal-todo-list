import { eventDays } from "./dates.ts";
import type { Task } from "./types.ts";

/** Just what's needed to tell when an event is, so one that isn't saved yet works too. */
export type Slot = Pick<Task, "due" | "start_time" | "end_time" | "repeat" | "repeat_day"> & { id?: string };
export type Overlap = { task: Task; day: string };

/** Without an end, an event counts as an hour, up to midnight. */
function endOf({ start_time: start, end_time: end }: Slot) {
  if (end && end > start!) return end;
  const [h, m] = start!.split(":");
  return h === "23" ? "24:00" : `${String(Number(h) + 1).padStart(2, "0")}:${m}`;
}

/** Events with a time on each day of a range. All-day ones and to-dos don't take up a time, so they never overlap. */
export function timedEvents(tasks: Task[], from: string, to: string) {
  const days = new Map<string, Task[]>();
  for (const t of tasks) {
    if (t.kind !== "event" || !t.due || !t.start_time) continue;
    for (const d of eventDays(t.due, t.repeat, t.repeat_day, from, to)) days.set(d, [...(days.get(d) ?? []), t]);
  }
  return days;
}

/** Other events at the same time on one day. One that starts as another ends is fine. */
export function overlapsOn(day: string, slot: Slot, events: Map<string, Task[]>) {
  if (!slot.start_time) return [];
  const end = endOf(slot);
  return (events.get(day) ?? []).filter((t) => t.id !== slot.id && t.start_time! < end && slot.start_time! < endOf(t))
    .sort((a, b) => a.start_time!.localeCompare(b.start_time!));
}

/** Everything an event overlaps on any of its dates, soonest first. */
export function overlapsOf(slot: Slot, events: Map<string, Task[]>, from: string, to: string): Overlap[] {
  if (!slot.due || !slot.start_time) return [];
  return eventDays(slot.due, slot.repeat, slot.repeat_day, from, to).flatMap((day) => overlapsOn(day, slot, events).map((task) => ({ task, day })));
}
