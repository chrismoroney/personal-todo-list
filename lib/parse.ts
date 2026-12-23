import { addDays, isRealDay, toDate } from "./dates.ts";
import type { Label } from "./types.ts";

export type Parsed = { title: string; label_id?: string; due?: string; priority?: number };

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

/** Reads "Call the dentist #personal @fri !high". Anything it doesn't recognize stays in the title. */
export function parseQuickAdd(text: string, labels: Label[], today: string): Parsed {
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
    }
    if (word[0] === "!" && Object.hasOwn(PRIORITY, rest)) { out.priority = PRIORITY[rest]; continue; }
    kept.push(word);
  }
  out.title = kept.join(" ");
  return out;
}
