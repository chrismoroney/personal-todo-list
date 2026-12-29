import { addDays, isRealDay, shiftMonth, toDate, toDay, weekOf } from "./dates.ts";
import type { Kind, Repeat } from "./types.ts";

export type Plain = { title: string; guess: Kind; due?: string; start_time?: string; end_time?: string; repeat?: Repeat };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const COUNTS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const FULL_DAY = "(?:sun|mon|tues|wednes|thurs|fri|satur)day";
const DAY = `(?:${FULL_DAY}|tues?|thu(?:rs?)?|sun|mon|wed|fri|sat)`;
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const PART = "(?:morning|afternoon|evening|night)";
const COUNT = "(\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten)";
const CLOCK = "(\\d{1,2})(?::([0-5]\\d))?\\s?(?:([ap])\\.?m\\b\\.?)?|(noon)";
const DASH = "\\s*(?:-|–|to|until|till)\\s*";

const START = "(?<=^|[\\s,(])";
const END = "(?![\\w'’/-])";
/** Words before a day that change what it means, as in "before Friday" or "Black Friday". */
const FREE = "(?<!\\b(?:before|after|since|until|till|than|from|for|last|other|the|a|black|good|cyber|first|second|third|fourth|\\d(?:st|nd|rd|th))\\s+)";
const LEAD = "((?:due\\s+)?(?:on|by)\\s+|due\\s+)?";
/** Marks where a phrase was taken out. */
const GONE = "\u0001";
/** What can follow a number that's a time or date. "At 3 with Sam" can be a time, and "at 3 shops" can't. */
const TAIL = `(?=\\s*(?:$|${GONE})|\\s*[,.;)]|\\s+(?:on|at|by|due|with|for|from|in|every|each|next|this|today|tonight|tomorrow|tmrw?|daily|weekly|biweekly|fortnightly|monthly|yearly|noon|${DAY}|${MONTH}|\\d{1,2}(?::\\d\\d|\\s?[ap]m|\\s?(?:-|–|to)\\s?\\d))\\b)`;

const DOING = /^(?:call|phone|text|email|message|reply|send|mail|buy|order|pay|pick|drop|get|grab|return|bring|take|clean|wash|fix|submit|finish|start|write|read|review|check|cancel|renew|book|schedule|make|do|water|feed|print|sign|file|update|prepare|pack|ask|tell|remember|remind|turn|put|set|move|study|practice|cook|vacuum|mow|walk|post|upload|download|register|apply|confirm)\b/i;
const LATE = /\b(?:dinner|supper|drinks|movie|concert|party|show|tonight|night|evening)\b/i;

const pad = (n: number) => String(n).padStart(2, "0");
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (n: number) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const count = (word: string) => (/^an?$/.test(word) ? 1 : Number(word) || COUNTS.indexOf(word));

/** Reads everyday dates and times, such as "Lunch with Sam tomorrow 12 to 1". Returns null if there are none. */
export function readPlain(text: string, today: string, has: { due?: boolean; time?: boolean }): Plain | null {
  let left = text;
  let due: string | undefined, start: string | undefined, end: string | undefined, repeat: Repeat | undefined, part: string | undefined;
  let deadline = false;

  /** Finds a phrase and takes it out of the title. `read` returns what to leave behind, or null if it isn't a match after all. */
  function take(source: string, read: (m: string[], before: string, after: string) => string | null) {
    for (const m of left.matchAll(new RegExp(START + source, "gi"))) {
      const leave = read(m.map((g) => g?.toLowerCase()), left.slice(0, m.index), left.slice(m.index + m[0].length));
      if (leave === null) continue;
      left = `${left.slice(0, m.index)} ${GONE} ${leave} ${left.slice(m.index + m[0].length)}`;
      return true;
    }
    return false;
  }
  const by = (lead?: string) => { if (lead && /by|due/.test(lead)) deadline = true; };
  const weekday = (word: string) => DAYS.indexOf(word.slice(0, 3));
  /** The next time a weekday comes around, today included. */
  const coming = (word: string) => addDays(today, (weekday(word) - toDate(today).getDay() + 7) % 7);
  /** This year's date, or next year's if it has passed. */
  function dated(month: number, day: number, year?: string) {
    const y = Number(today.slice(0, 4));
    const years = year ? [year.length === 2 ? 2000 + Number(year) : Number(year)] : [y, y + 1];
    return years.map((n) => `${n}-${pad(month)}-${pad(day)}`).find((d) => isRealDay(d) && (!!year || d >= today));
  }
  const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3)) + 1;
  const set = (day: string | undefined, lead?: string) => { if (!day) return null; due = day; by(lead); return ""; };

  // ---- Repeats and dates ----
  // "Monday and Wednesday" or "Friday to Sunday" is more than one date, which a task can't have.
  const many = new RegExp(`\\b${DAY}s?\\s*(?:,|and|&|or|-|–|to|through|thru)\\s*(?:and\\s+)?${DAY}s?\\b`, "i").test(text);
  if (!has.due) {
    if (!many) take(`(?:every|each)\\s+(?:other|second|2nd)\\s+(${DAY})(?:\\s+(${PART}))?${END}`, (m) => { repeat = "biweekly"; part = m[2]; return set(coming(m[1])); })
      || take(`(?:every|each)\\s+(${DAY})(?:\\s+(${PART}))?${END}`, (m) => { repeat = "weekly"; part = m[2]; return set(coming(m[1])); })
      || take(`on\\s+(${FULL_DAY})s${END}`, (m) => { repeat = "weekly"; return set(coming(m[1])); });
    if (!repeat) take(`(?:every|each)\\s+(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?${END}`, (m) => {
      const day = dated(monthOf(m[1]), Number(m[2]));
      if (day) repeat = "yearly";
      return set(day);
    });
  }
  if (!repeat) take(`(?:every|each)\\s+(?:other|second|2|two)\\s+weeks?${END}`, () => { repeat = "biweekly"; return ""; });
  // "The 1st of every month" is read with the dates.
  if (!repeat) take(`(?<!\\bof\\s+)(?:every|each)\\s+(day|weekday|week|month|year|${PART})${END}`, (m) => {
    repeat = m[1] === "weekday" ? "weekdays" : m[1] === "week" ? "weekly" : m[1] === "month" ? "monthly" : m[1] === "year" ? "yearly" : "daily";
    if (repeat === "daily" && m[1] !== "day") part = m[1];
    return "";
  });
  if (!repeat) take(`(daily|weekly|biweekly|fortnightly|monthly|yearly|annually)${TAIL}`, (m) => {
    repeat = m[1] === "annually" ? "yearly" : m[1] === "fortnightly" ? "biweekly" : m[1] as Repeat;
    return "";
  });

  if (!has.due && !due) {
    const weekdayFirst = `(?:${DAY},?\\s+)?`;
    const year = "(?:,?\\s+(20\\d\\d))?";
    // Not "Jan 5pm", and not "Jan 5 to 8", which is more than one day.
    const single = `(?!\\d|:\\d|\\s?[ap]m\\b)(?!\\s*(?:-|–|to|through)\\s*(?:\\d{1,2}(?:st|nd|rd|th)?${END}|${MONTH}\\s+\\d))`;
    take(`${FREE}${LEAD}${weekdayFirst}(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?${single}${year}${END}`, (m) => set(dated(monthOf(m[2]), Number(m[3]), m[4]), m[1]))
      || take(`${FREE}${LEAD}${weekdayFirst}(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})${year}${END}(?!\\s+\\d)`, (m) => set(dated(monthOf(m[3]), Number(m[2]), m[4]), m[1]))
      || take(`${FREE}${LEAD}(\\d{4}-\\d\\d-\\d\\d)${END}`, (m) => set(isRealDay(m[2]) ? m[2] : undefined, m[1]))
      || take(`${FREE}${LEAD}${weekdayFirst}(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?${TAIL}`, (m) => set(dated(Number(m[2]), Number(m[3]), m[4]), m[1]))
      || take(`${FREE}((?:due\\s+)?(?:on|by)\\s+(?:${DAY},?\\s+)?|due\\s+|${DAY},?\\s+)(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)(\\s+of\\s+(?:every|each|the)\\s+month)?${TAIL}`, (m) => {
        if (m[3] && !m[3].includes("the")) repeat = "monthly";
        const day = [0, 1, 2].map((n) => `${shiftMonth(today, n).slice(0, 8)}${pad(Number(m[2]))}`).find((d) => isRealDay(d) && d >= today);
        return set(day, m[1]);
      })
      || take(`${FREE}${LEAD}(today|tonight|tomorrow|tmrw?)(?:\\s+(${PART}))?${END}`, (m) => {
        if (m[2] === "tonight") part = "tonight";
        part ??= m[3];
        return set(m[2][2] === "d" || m[2] === "tonight" ? today : addDays(today, 1), m[1]);
      })
      || take(`this\\s+(${PART})${END}`, (m) => { part = m[1]; return set(today); })
      || (!many && take(`${FREE}${LEAD}(?:(this|next)\\s+)?(${DAY})(?:\\s+(${PART}))?${END}`, (m, _, after) => {
        const [, lead, which, name] = m;
        // "Sat" and "sun" are words too, so a short name needs more to go on.
        if (!name.endsWith("day") && !lead && !which && !m[4] && !/^\s*(?:$|,|at\b|from\b|noon\b|\d)/i.test(after)) return null;
        part ??= m[4];
        const next = coming(name);
        const day = which === "next" ? addDays(weekOf(today)[0], 7 + weekday(name)) : next === today && !which ? addDays(today, 7) : next;
        return set(day, lead);
      }))
      || take(`in\\s+${COUNT}\\s+(day|week|month)s?${END}`, (m) => {
        const n = count(m[1]);
        if (m[2] !== "month") return set(addDays(today, n * (m[2] === "week" ? 7 : 1)));
        const first = shiftMonth(today, n);
        const last = Number(addDays(shiftMonth(first, 1), -1).slice(8));
        return set(`${first.slice(0, 8)}${pad(Math.min(Number(today.slice(8)), last))}`);
      });
  }

  // ---- Times ----
  if (!has.time) {
    let phrase: string | undefined;
    // Only taken out of the title if there's a time to go with it.
    const inThe = left.match(new RegExp(`\\s(?:in\\s+the\\s+(morning|afternoon|evening)|at\\s+(night))${END}`, "i"));
    if (inThe) phrase = (inThe[1] ?? inThe[2]).toLowerCase();
    const when = part ?? phrase;
    const late = when ? when !== "morning" : LATE.test(text);

    /** Minutes into the day. Without am or pm, it goes by the time of day, then by what's likely. */
    function read(hour?: string, mins?: string, half?: string, noon?: string) {
      if (noon) return 720;
      let h = Number(hour);
      if (half) { if (h < 1 || h > 12) return null; h = (h % 12) + (half === "p" ? 12 : 0); }
      else if (h > 23 || (!mins && (h < 1 || h > 12))) return null;
      else if (hour![0] !== "0" && h < 12 && (late || (when !== "morning" && h < 7))) h += 12;
      return h * 60 + Number(mins ?? 0);
    }

    const ranged = take(`(from\\s+|between\\s+|at\\s+)?(?:${CLOCK})(?:${DASH}|\\s+and\\s+)(?:${CLOCK})(?![\\w'’/:-])`, (m, before, after) => {
      const [, lead, h1, m1, a1, n1, h2, m2, a2, n2] = m;
      const between = lead?.startsWith("between");
      if (/\sand\s/.test(m[0]) !== !!between) return null;
      // "Chapters 3 to 5" isn't a time, but "tomorrow 12 to 1" is.
      if (!a1 && !a2 && !n1 && !n2 && !m1 && !m2) {
        if (!new RegExp(`^${TAIL}`, "i").test(after)) return null;
        if (!lead && !(due && (before.trimEnd().endsWith(GONE) || after.trimStart().startsWith(GONE)))) return null;
      }
      let from = read(h1, m1, a1, n1);
      let to = read(h2, m2, a2, n2);
      if (from === null || to === null) return null;
      const free1 = !a1 && !n1 && Number(h1) <= 12, free2 = !a2 && !n2 && Number(h2) <= 12;
      // "3-4pm" is all afternoon, and "11-1pm" starts in the morning.
      if (free1 && !free2) { from = (from % 720) + (to >= 720 ? 720 : 0); if (from >= to) from -= 720; if (from < 0) return null; }
      if (free2 && to <= from) to = to % 720 > from % 720 && from >= 720 ? (to % 720) + 720 : (to % 720) + 720;
      if (to > from && to < 1440) { start = clock(from); end = clock(to); return ""; }
      // Past midnight, which an end time can't be.
      if (free1 && free2) return null;
      start = clock(from);
      return `until ${m[0].split(/\s*(?:-|–|\bto\b|\buntil\b|\btill\b|\band\b)\s*/).at(-1)}`;
    });
    if (!ranged) {
      const block = "(?<!\\b(?:until|till|before|after|than|to|for|under|over|the|a)\\s+)";
      take(`${block}(at\\s+|by\\s+|due\\s+(?:at\\s+|by\\s+)?)?(?:${CLOCK})(?![\\w'’/:-])`, (m, before, after) => {
        const [, lead, h, mins, half, noon] = m;
        // "8am and 8pm" is two times, which a task can't have.
        if (/^\s*(?:and|or|&|,)\s*\d/i.test(after) || /\d\s?(?:[ap]\.?m\.?)?\s*(?:and|or|&)\s*$/i.test(before)) return null;
        // A bare number needs "at" before it, and nothing after it that it could be counting.
        if (!mins && !half && !noon && (!lead || !new RegExp(`^${TAIL}`, "i").test(after))) return null;
        const at = read(h, mins, half, noon);
        if (at === null) return null;
        by(lead);
        start = clock(at);
        return "";
      });
      if (start) take(`for\\s+(?:(half\\s+an)|${COUNT}(\\.5)?)\\s*(hours?|hrs?|minutes?|mins?)${END}`, (m) => {
        const n = (m[1] ? 0.5 : count(m[2]) + (m[3] ? 0.5 : 0)) * (m[4][0] === "h" ? 60 : 1);
        if (!n || minutes(start!) + n >= 1440) return null;
        end = clock(minutes(start!) + Math.round(n));
        return "";
      });
    }
    if (start && phrase) take(`(?:in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+night)${END}`, () => "");
  }

  if (!due && !start && !repeat) return null;
  // Some of the date is still in the title, such as "every other Friday", so a time alone would land on the wrong day.
  if (!due && !has.due && new RegExp(`\\b(?:every|each|${FULL_DAY}s?|today|tomorrow|${MONTH}\\s+\\d+)\\b`, "i").test(left)) return null;
  if (part && part !== "tonight" && !start) left += part === "night" ? " at night" : ` in the ${part}`;
  if (repeat === "weekdays" && !due && !has.due) for (due = today; [0, 6].includes(toDate(due).getDay());) due = addDays(due, 1);

  let title = left.replaceAll(GONE, "").replace(/\s+/g, " ").replace(/\s+([,.;:!?)])/g, "$1").replace(/^[\s,;:.–-]+|[\s,;:–-]+$/g, "");
  title = title.replace(/^(?:please\s+)?remind me to\s+/i, () => { deadline = true; return ""; });
  if (!title) return null;
  if (/^[A-Z]/.test(text)) title = title[0].toUpperCase() + title.slice(1);

  const guess: Kind = start && !deadline && (end || !DOING.test(title)) ? "event" : "task";
  return { title, guess, ...(due && { due }), ...(start && { start_time: start }), ...(end && { end_time: end }), ...(repeat && { repeat }) };
}
