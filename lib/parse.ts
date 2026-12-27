import { addDays, isRealDay, toDate } from "./dates.ts";
import { readPlain } from "./plain.ts";
import type { Kind, Label, Repeat } from "./types.ts";

export type Parsed = {
  title: string; kind?: Kind; label_id?: string; due?: string; start_time?: string; end_time?: string; priority?: number; repeat?: Repeat;
  /** What it's likely to be, when everyday words gave a date or time. */
  guess?: Kind;
};

const PRIORITY: Record<string, number> = { low: 1, "1": 1, medium: 2, med: 2, "2": 2, high: 3, "3": 3 };
const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const slug = (s: string) => s.toLowerCase().replace(/\s+/g, "-");

function parseDay(word: string, today: string) {
  if (word === "today") return today;
  if (word === "tomorrow" || word === "tmr") return addDays(today, 1);
  if (isRealDay(word)) return word;
  const md = word.match(/^(\d{1,2})[/-](\d{1,2})$/);
  if (md) {
    const rest = `${md[1].padStart(2, "0")}-${md[2].padStart(2, "0")}`;
    const year = Number(today.slice(0, 4));
    const day = [`${year}-${rest}`, `${year + 1}-${rest}`].find((d) => isRealDay(d) && d >= today);
    return day;
  }
  const i = word.length >= 3 ? WEEK.findIndex((d) => d.startsWith(word)) : -1;
  if (i < 0) return undefined;
  return addDays(today, (i - toDate(today).getDay() + 7) % 7 || 7);
}

/** Reads 3pm, 3:30pm or 15:30. A bare number could be anything, so it doesn't count. */
function parseClock(word: string) {
  const m = word.match(/^(\d{1,2})(?::(\d\d))?(am|pm)?$/);
  if (!m || (!m[2] && !m[3])) return undefined;
  let hour = Number(m[1]);
  if (m[3]) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (m[3] === "pm" ? 12 : 0);
  }
  if (hour > 23 || Number(m[2] ?? 0) > 59) return undefined;
  return `${String(hour).padStart(2, "0")}:${m[2] ?? "00"}`;
}

function parseTime(word: string) {
  const [from, to, ...rest] = word.split("-");
  const start_time = parseClock(from);
  if (!start_time || rest.length) return undefined;
  if (to === undefined) return { start_time };
  const end_time = parseClock(to);
  return end_time && end_time > start_time ? { start_time, end_time } : undefined;
}

/**
 * Reads "Dentist Friday at 3pm" and "Call the dentist #personal @fri @3pm !high". Anything it doesn't recognize stays in the title.
 * With `plain` off, it only reads the symbols.
 */
export function parseQuickAdd(text: string, labels: Label[], today: string, plain = true): Parsed {
  const out: Parsed = { title: "" };
  const kept: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const rest = word.slice(1).toLowerCase();
    if (rest && word[0] === "#") {
      const exact = labels.find((l) => slug(l.name) === rest);
      const near = labels.filter((l) => slug(l.name).startsWith(rest));
      const hit = exact ?? (near.length === 1 ? near[0] : undefined);
      if (hit) { out.label_id = hit.id; continue; }
    }
    if (rest && word[0] === "@") {
      const day = parseDay(rest, today);
      if (day) { out.due = day; continue; }
      const time = parseTime(rest);
      if (time) { out.start_time = time.start_time; out.end_time = time.end_time; continue; }
    }
    if (word.toLowerCase() === "!event") { out.kind = "event"; continue; }
    if (word[0] === "!" && Object.hasOwn(PRIORITY, rest)) { out.priority = PRIORITY[rest]; continue; }
    kept.push(word);
  }
  out.title = kept.join(" ");
  return { ...out, ...(plain && readPlain(out.title, today, { due: !!out.due, time: !!out.start_time })) };
}
