import ICAL from "ical.js";
import { addDays, nextDue, toDate, toDay } from "./dates.ts";
import type { Store } from "./store.ts";
import type { Label, Task } from "./types.ts";

export type Choice = "backup" | "calendar";
export type Download = { name: string; type: string; text: string };
type Everything = { tasks: Task[]; labels: Label[] };

// Lines may have 75 bytes, and the package doesn't count the space that starts a continued one.
ICAL.foldLength = 74;

/** Goes up when the layout of a backup changes, so that whatever reads one can tell. */
export const BACKUP_VERSION = 1;

/** Busy times belong to the work calendar, not to the person. */
const own = (tasks: Task[]) => tasks.filter((t) => !t.work_id);

/** Every event, to-do and label. Each field is named here, so nothing else about a row or the account can slip in. */
export function backupFile({ tasks, labels }: Everything, now: Date) {
  const rows = (kind: Task["kind"]) => own(tasks).filter((t) => t.kind === kind).map((t) => ({
    id: t.id, kind: t.kind, title: t.title, notes: t.notes, label_id: t.label_id, due: t.due, start_time: t.start_time, end_time: t.end_time,
    priority: t.priority, repeat: t.repeat, repeat_day: t.repeat_day, repeat_from: t.repeat_from, completed_at: t.completed_at,
    remind_before: t.remind_before, created_at: t.created_at,
  }));
  return JSON.stringify({
    version: BACKUP_VERSION,
    created_at: now.toISOString(),
    labels: labels.map(({ id, name, color, created_at }) => ({ id, name, color, created_at })),
    events: rows("event"),
    todos: rows("task"),
  }, null, 2) + "\n";
}

const lastOfMonth = (day: string) => { const d = toDate(day); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const inFebruary = (day: string) => day.slice(5, 7) === "02";

type Series = { uid: string; due: string; rule: string | null };

/**
 * The calendar events that fall on the same dates as eventDays. Mostly that's one. Dates that a simple rule
 * can't cover get an event of their own, as apps disagree about the fancier rules.
 */
function seriesFor({ id, repeat, repeat_day }: Task, due: string): Series[] {
  const anchor = repeat_day ?? toDate(due).getDate();
  const next = (day: string) => nextDue(day, repeat, day, anchor)!;
  const byMonth = repeat === "monthly" || repeat === "yearly";

  // The first date can be off the pattern, such as a Saturday before a run of weekdays.
  const off = repeat === "weekdays" ? [0, 6].includes(toDate(due).getDay()) : byMonth && toDate(due).getDate() !== Math.min(anchor, lastOfMonth(due));
  const first: Series[] = off ? [{ uid: `${id}-first`, due, rule: null }] : [];
  const start = off ? next(due) : due;
  const main = (rule: string | null) => [...first, { uid: id, due: start, rule }];

  const endOfFebruary = "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1";
  switch (repeat) {
    case "none": return main(null);
    case "daily": return main("FREQ=DAILY");
    case "weekdays": return main("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    case "weekly": return main("FREQ=WEEKLY");
    case "biweekly": return main("FREQ=WEEKLY;INTERVAL=2");
    case "yearly": return main(inFebruary(start) && anchor >= 29 ? endOfFebruary : "FREQ=YEARLY");
    case "monthly": {
      if (anchor <= 28) return main("FREQ=MONTHLY");
      if (anchor === 31) return main("FREQ=MONTHLY;BYMONTHDAY=-1");
      // On the 29th or 30th, except that February has its last day.
      let february = start;
      while (!inFebruary(february)) february = next(february);
      return [
        ...first,
        { uid: id, due: inFebruary(start) ? next(start) : start, rule: `FREQ=MONTHLY;BYMONTH=1,3,4,5,6,7,8,9,10,11,12;BYMONTHDAY=${anchor}` },
        { uid: `${id}-february`, due: february, rule: endOfFebruary },
      ];
    }
  }
}

/** Only line breaks and tabs are allowed in a calendar's text, and the package escapes only \n. */
const clean = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");

/**
 * The events as an iCalendar file. The planner's times don't belong to a time zone, so they're written without one and
 * mean the clock on the wall. `zone` is a hint for apps that would otherwise take them as UTC.
 */
export function calendarFile({ tasks, labels }: Everything, now: Date, zone: string) {
  const names = new Map(labels.map((l) => [l.id, l.name]));
  const calendar = new ICAL.Component("vcalendar");
  calendar.addPropertyWithValue("version", "2.0");
  calendar.addPropertyWithValue("prodid", "-//Personal calendar and to-do list//EN");
  calendar.addPropertyWithValue("calscale", "GREGORIAN");
  calendar.addPropertyWithValue("x-wr-timezone", zone);

  const put = (t: Task, { uid, due, rule }: Series) => {
    const event = new ICAL.Component("vevent");
    event.addPropertyWithValue("uid", uid);
    event.addPropertyWithValue("dtstamp", ICAL.Time.fromJSDate(now, true));
    event.addPropertyWithValue("summary", clean(t.title));
    if (t.notes) event.addPropertyWithValue("description", clean(t.notes));
    const at = (time: string) => ICAL.Time.fromDateTimeString(`${due}T${time}:00`);
    if (t.start_time) {
      event.addPropertyWithValue("dtstart", at(t.start_time));
      if (t.end_time) event.addPropertyWithValue("dtend", at(t.end_time));
    } else {
      event.addPropertyWithValue("dtstart", ICAL.Time.fromDateString(due));
      event.addPropertyWithValue("dtend", ICAL.Time.fromDateString(addDays(due, 1))); // the end is the day after
    }
    if (rule) event.addPropertyWithValue("rrule", ICAL.Recur.fromString(rule));
    const label = names.get(t.label_id ?? "");
    if (label) event.addPropertyWithValue("categories", clean(label));
    calendar.addSubcomponent(event);
  };

  for (const t of own(tasks)) if (t.kind === "event" && t.due) for (const one of seriesFor(t, t.due)) put(t, one);
  return calendar.toString() + "\r\n";
}

/** Loads everything and makes the chosen file. Throws, with a reason to show, rather than make one with something missing. */
export async function makeDownload(choice: Choice, store: Pick<Store, "loadAll">, now = new Date()): Promise<Download> {
  let all: Everything;
  try { all = await store.loadAll(); } catch {
    throw new Error("Couldn’t load all of your data, so no file was saved. Check your connection and try again.");
  }
  const day = toDay(now);
  if (choice === "backup") return { name: `planner-backup-${day}.json`, type: "application/json", text: backupFile(all, now) };
  if (!own(all.tasks).some((t) => t.kind === "event" && t.due)) throw new Error("You don’t have any events to put in a calendar file yet.");
  return { name: `planner-events-${day}.ics`, type: "text/calendar;charset=utf-8", text: calendarFile(all, now, Intl.DateTimeFormat().resolvedOptions().timeZone) };
}
