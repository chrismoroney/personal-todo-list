import { createHash } from "node:crypto";
import ICAL from "ical.js";
import { addDays } from "./dates.ts";

/** A busy time from the work calendar, on the person's own clock. */
export type Block = {
  /** A fingerprint of the meeting's id, with #20270106 after it for one date of a repeating meeting. */
  work_id: string;
  due: string; start_time: string | null; end_time: string | null;
};

const HOSTS = ["outlook.office365.com", "outlook.office.com", "outlook.live.com"];

/** Only Outlook's own calendar links, so the server can't be sent to fetch anything else. */
export function isOutlookLink(link: string) {
  try {
    const u = new URL(link);
    return u.protocol === "https:" && HOSTS.includes(u.hostname) && !u.port && !u.username && !u.password && u.pathname.toLowerCase().endsWith(".ics");
  } catch { return false; }
}

/** What a clock in a time zone shows at a moment. */
export function clockIn(zone: string) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  return (at: Date) => {
    const p = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
    return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
}

/**
 * The busy times in an Outlook calendar file from one day to another. Free, tentative and away
 * times are left out, and so is every title: only the times are used.
 */
export function busyBlocks(file: string, { zone, from, to, allDay }: { zone: string; from: string; to: string; allDay: boolean }): Block[] {
  const calendar = new ICAL.Component(ICAL.parse(file) as unknown[]);
  if (calendar.name !== "vcalendar") throw new Error("Not a calendar");
  const read = clockIn(zone);
  const clock = (t: ICAL.Time) => t.zone === ICAL.Timezone.localTimezone
    ? { day: t.toString().slice(0, 10), time: t.toString().slice(11, 16) } // no time zone given
    : read(t.toJSDate());

  const all = calendar.getAllSubcomponents("vevent").map((c) => new ICAL.Event(c, { strictExceptions: true, exceptions: [] }));
  const main = new Map(all.filter((e) => !e.isRecurrenceException()).map((e) => [e.uid, e]));
  const alone: ICAL.Event[] = [];
  for (const e of all) if (e.isRecurrenceException()) {
    const series = main.get(e.uid);
    if (series) series.relateException(e); else alone.push(e);
  }

  // Outlook's own ids can hold a company's name, so they don't leave this function.
  const id = (e: ICAL.Event) => createHash("sha256").update(e.uid).digest("hex").slice(0, 32);
  const dated = (e: ICAL.Event, day: string) => `${id(e)}#${day.replaceAll("-", "")}`;

  const blocks = new Map<string, Block>();
  const daysTaken = new Set<string>();
  function put(e: ICAL.Event, start: ICAL.Time, end: ICAL.Time, original: ICAL.Time | null) {
    const own = (name: string) => String(e.component.getFirstPropertyValue(name) ?? "").toUpperCase();
    if ((own("x-microsoft-cdo-busystatus") || own("summary")) !== "BUSY" || own("status") === "CANCELLED") return;
    const add = (work_id: string, due: string, start_time: string | null, end_time: string | null) => {
      if (due >= from && due <= to) blocks.set(work_id, { work_id, due, start_time, end_time });
    };

    if (start.isDate || own("x-microsoft-cdo-alldayevent") === "TRUE") {
      if (!allDay) return;
      const first = start.toString().slice(0, 10);
      const last = addDays(end.toString().slice(0, 10), -1); // the end is the day after
      for (let day = first; day === first || (day <= last && day <= to); day = addDays(day, 1)) {
        // The same holiday is often there twice.
        if (daysTaken.has(day)) continue;
        daysTaken.add(day);
        add(original || last > first ? dated(e, day) : id(e), day, null, null);
      }
      return;
    }
    const s = clock(start), f = clock(end);
    // A time that runs past midnight stays on the day it starts.
    const ends = f.day > s.day ? "23:59" : f.time;
    add(original ? dated(e, original.toString().slice(0, 10)) : id(e), s.day, s.time, ends > s.time ? ends : null);
  }

  // A moved date can land well before or after the one it replaces.
  const stop = addDays(to, 31);
  for (const e of main.values()) {
    if (!e.isRecurring()) { put(e, e.startDate, e.endDate, null); continue; }
    const dates = e.iterator();
    for (let next = dates.next(), n = 0; next && next.toString().slice(0, 10) <= stop && n < 5000; next = dates.next(), n++) {
      const d = e.getOccurrenceDetails(next);
      put(d.item, d.startDate, d.endDate, d.recurrenceId);
    }
  }
  for (const e of alone) put(e, e.startDate, e.endDate, e.recurrenceId);
  return [...blocks.values()].sort((a, b) => a.due.localeCompare(b.due) || (a.start_time ?? "").localeCompare(b.start_time ?? ""));
}
