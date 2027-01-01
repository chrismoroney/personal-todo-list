import assert from "node:assert/strict";
import { test } from "node:test";
import { comingRepeats, eventDays, monthWeeks, moveChoices, moveTo, nextDue, nextEventDay, shiftMonth, skipOnce, weekOf } from "./dates.ts";
import { parseQuickAdd } from "./parse.ts";
import type { Repeat } from "./types.ts";

const today = "2026-12-23"; // a Wednesday
const labels = ["Work", "Personal", "Side Project"].map((name, i) => ({ id: String(i), name, color: "", created_at: "" }));

test("repeats land on the right day", () => {
  assert.equal(nextDue("2026-12-23", "daily", today, null), "2026-12-24");
  assert.equal(nextDue("2026-12-25", "weekdays", today, null), "2026-12-28");
  assert.equal(nextDue("2026-12-23", "weekly", today, null), "2026-12-30");
  assert.equal(nextDue("2026-12-23", "none", today, null), null);
});

test("every-2-weeks repeats skip a week, and stay on their weeks when overdue", () => {
  assert.equal(nextDue("2026-12-29", "biweekly", "2026-12-29", null), "2027-01-12");
  assert.equal(nextDue("2026-12-29", "biweekly", "2027-01-05", null), "2027-01-12"); // finished a week late
  assert.equal(nextDue("2026-12-29", "biweekly", "2027-01-12", null), "2027-01-26"); // finished on the next one's day
  assert.deepEqual(comingRepeats("2026-12-29", "biweekly", "2026-12-29", null, "2026-12-27", "2027-02-06"), ["2027-01-12", "2027-01-26"]);
  assert.deepEqual(eventDays("2026-12-29", "biweekly", null, "2027-01-01", "2027-01-31"), ["2027-01-12", "2027-01-26"]);
  assert.equal(nextEventDay("2026-12-29", "biweekly", null, "2027-01-06"), "2027-01-12");
});

test("overdue repeats skip ahead instead of piling up", () => {
  assert.equal(nextDue("2026-12-01", "daily", today, null), "2026-12-24");
  assert.equal(nextDue("2026-12-01", "weekly", today, null), "2026-12-29");
});

test("monthly repeats keep the 31st after a short month", () => {
  assert.equal(nextDue("2027-01-31", "monthly", "2027-01-31", 31), "2027-02-28");
  assert.equal(nextDue("2027-02-28", "monthly", "2027-02-28", 31), "2027-03-31");
});

test("yearly repeats keep the same month and day", () => {
  assert.equal(nextDue("2027-02-03", "yearly", "2027-02-03", 3), "2028-02-03");
  assert.equal(nextDue("2027-02-03", "yearly", today, 3), "2028-02-03"); // finished early
  assert.equal(nextDue("2024-02-03", "yearly", today, 3), "2027-02-03"); // overdue
});

test("yearly repeats on February 29 come back in leap years", () => {
  assert.equal(nextDue("2028-02-29", "yearly", "2028-02-29", 29), "2029-02-28");
  assert.equal(nextDue("2031-02-28", "yearly", "2031-02-28", 29), "2032-02-29");
});

test("moving to today changes only the date when that can't shift a repeat", () => {
  const same = (due: string, repeat: Repeat, repeat_day: number | null) =>
    assert.deepEqual(moveTo({ due, repeat, repeat_day }, today, today),
      { moved: { due: today, repeat, repeat_day }, original: { due, repeat, repeat_day }, next: null });
  same("2026-12-01", "none", null);
  same("2026-12-20", "daily", null);
  same("2026-12-21", "weekdays", null);
  same("2026-12-16", "weekly", null); // also a Wednesday
  same("2026-12-05", "monthly", 5); // the 5th is over, so January 5 is next either way
  same("2026-12-20", "yearly", 20);
});

test("moving to today keeps repeats on their usual day", () => {
  const splits = (due: string, repeat: Repeat, repeat_day: number | null, next: string, day = today) =>
    assert.deepEqual(moveTo({ due, repeat, repeat_day }, day, day), {
      moved: { due: day, repeat: "none", repeat_day: null },
      original: { due, repeat, repeat_day },
      next: { due: next, repeat, repeat_day },
    });
  splits("2026-12-21", "weekly", null, "2026-12-28"); // Mondays
  splits("2026-11-02", "weekly", null, "2026-12-28"); // missed for weeks
  splits("2026-11-28", "monthly", 28, "2026-12-28"); // still to come this month
  splits("2027-01-31", "monthly", 31, "2027-02-28", "2027-02-03");
  splits("2026-11-20", "yearly", 20, "2027-11-20"); // not December 20
});

test("moving to today remembers the day of a repeat that never saved one", () => {
  assert.equal(moveTo({ due: "2027-01-30", repeat: "monthly", repeat_day: null }, "2027-01-31", "2027-01-31").moved.repeat_day, 30);
});

test("moving to a later day changes only the date when that can't shift a repeat", () => {
  const same = (due: string | null, repeat: Repeat, repeat_day: number | null, day: string) =>
    assert.deepEqual(moveTo({ due, repeat, repeat_day }, day, today),
      { moved: { due: day, repeat, repeat_day }, original: { due, repeat, repeat_day }, next: null });
  same(null, "none", null, "2026-12-24");
  same("2026-12-23", "none", null, "2027-03-01");
  same("2026-12-25", "weekdays", null, "2026-12-26"); // Friday to Saturday, and Monday is next either way
  same("2027-01-05", "monthly", 5, "2027-01-09");
  same("2027-01-05", "monthly", 5, "2027-01-02"); // earlier
});

test("moving a repeat onto its next date doesn't leave two there", () => {
  const joins = (due: string, repeat: Repeat, repeat_day: number | null, day: string) =>
    assert.deepEqual(moveTo({ due, repeat, repeat_day }, day, today),
      { moved: { due: day, repeat, repeat_day }, original: { due, repeat, repeat_day }, next: null });
  joins("2026-12-23", "daily", null, "2026-12-24");
  joins("2026-12-21", "weekly", null, "2026-12-28"); // overdue
  joins("2026-12-28", "weekly", null, "2027-01-04");
  joins("2027-01-31", "monthly", 31, "2027-02-28"); // still the 31st after that
});

test("moving to a later day keeps repeats on their usual days", () => {
  const splits = (due: string, repeat: Repeat, repeat_day: number | null, day: string, next: string) =>
    assert.deepEqual(moveTo({ due, repeat, repeat_day }, day, today), {
      moved: { due: day, repeat: "none", repeat_day: null },
      original: { due, repeat, repeat_day },
      next: { due: next, repeat, repeat_day },
    });
  splits("2026-12-23", "weekly", null, "2026-12-24", "2026-12-30");
  splits("2026-12-28", "weekly", null, "2026-12-26", "2027-01-04"); // earlier, so the 28th is the one that moved
  splits("2026-12-21", "weekly", null, "2027-01-02", "2026-12-28"); // doesn't pass over the 28th
  splits("2026-12-23", "daily", null, "2026-12-28", "2026-12-24"); // or the days until then
  splits("2026-12-29", "biweekly", null, "2027-01-05", "2027-01-12"); // stays on its weeks
  splits("2026-12-28", "monthly", 28, "2027-01-04", "2027-01-28");
  splits("2026-12-31", "yearly", 31, "2027-01-02", "2027-12-31");
});

test("move choices fit the day of the week", () => {
  const days = (day: string, due: string | null = null) => Object.fromEntries(moveChoices(due, day).map((c) => [c.name, c.day]));
  const on = (day: string, tomorrow: string, weekend: string, week: string) =>
    assert.deepEqual(days(day), { Today: day, Tomorrow: tomorrow, "This weekend": weekend, "Next week": week });
  on("2026-12-23", "2026-12-24", "2026-12-26", "2026-12-28"); // Wednesday
  on("2026-12-25", "2026-12-26", "2026-12-26", "2026-12-28"); // Friday
  on("2026-12-26", "2026-12-27", "2026-12-26", "2026-12-28"); // Saturday
  on("2026-12-27", "2026-12-28", "2026-12-27", "2026-12-28"); // Sunday
  on("2026-12-28", "2026-12-29", "2027-01-02", "2027-01-04"); // Monday
});

test("move choices leave out the current date", () => {
  const names = (due: string | null, day = today) => moveChoices(due, day).map((c) => c.name);
  assert.deepEqual(names(today), ["Tomorrow", "This weekend", "Next week"]);
  assert.deepEqual(names("2026-12-26"), ["Today", "Tomorrow", "Next week"]);
  assert.deepEqual(names("2026-12-26", "2026-12-26"), ["Tomorrow", "Next week"]); // a Saturday, so the weekend is today
  assert.deepEqual(names("2026-12-20"), ["Today", "Tomorrow", "This weekend", "Next week"]);
});

test("skipping moves a repeat to its next date, and can be undone", () => {
  const skips = (due: string, repeat: Repeat, next: string) =>
    assert.deepEqual(skipOnce({ due, repeat, repeat_day: null }, today), { skipped: { due: next, repeat_day: null }, original: { due, repeat_day: null } });
  skips("2026-12-23", "daily", "2026-12-24");
  skips("2026-12-25", "weekdays", "2026-12-28");
  skips("2026-12-23", "weekly", "2026-12-30");
  skips("2026-12-23", "biweekly", "2027-01-06");
  skips("2026-12-30", "weekly", "2027-01-06"); // skipped early
  skips("2026-12-01", "weekly", "2026-12-29"); // overdue
});

test("skipping keeps the original day after a short month", () => {
  const skip = (due: string, repeat: Repeat, repeat_day: number | null) => skipOnce({ due, repeat, repeat_day }, today)?.skipped;
  assert.deepEqual(skip("2027-01-31", "monthly", 31), { due: "2027-02-28", repeat_day: 31 });
  assert.deepEqual(skip("2027-02-28", "monthly", 31), { due: "2027-03-31", repeat_day: 31 });
  assert.deepEqual(skip("2028-02-29", "yearly", 29), { due: "2029-02-28", repeat_day: 29 });
  assert.deepEqual(skip("2031-02-28", "yearly", 29), { due: "2032-02-29", repeat_day: 29 });
  // One that never saved its day saves it now, and undo takes it off again.
  assert.deepEqual(skipOnce({ due: "2027-01-31", repeat: "monthly", repeat_day: null }, today),
    { skipped: { due: "2027-02-28", repeat_day: 31 }, original: { due: "2027-01-31", repeat_day: null } });
});

test("only a repeat with a date can be skipped", () => {
  assert.equal(skipOnce({ due: "2026-12-23", repeat: "none", repeat_day: null }, today), null);
  assert.equal(skipOnce({ due: null, repeat: "weekly", repeat_day: null }, today), null);
});

test("coming repeats fill the days on screen", () => {
  assert.deepEqual(comingRepeats("2026-12-23", "daily", today, null, "2026-12-20", "2026-12-26"), ["2026-12-24", "2026-12-25", "2026-12-26"]);
  assert.deepEqual(comingRepeats("2026-12-24", "weekdays", today, null, "2026-12-20", "2026-12-29"), ["2026-12-25", "2026-12-28", "2026-12-29"]);
  assert.deepEqual(comingRepeats("2026-12-01", "weekly", today, null, "2026-11-29", "2027-01-05"), ["2026-12-29", "2027-01-05"]); // overdue
  assert.deepEqual(comingRepeats("2026-12-31", "monthly", today, 31, "2027-02-01", "2027-03-31"), ["2027-02-28", "2027-03-31"]);
  assert.deepEqual(comingRepeats("2026-12-23", "none", today, null, "2026-12-20", "2027-12-26"), []);
});

test("events repeat on every date, past ones included", () => {
  assert.deepEqual(eventDays("2026-12-01", "weekly", null, "2026-12-06", "2026-12-31"), ["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
  assert.deepEqual(eventDays("2026-12-08", "weekly", null, "2026-12-06", "2026-12-15"), ["2026-12-08", "2026-12-15"]);
  assert.deepEqual(eventDays("2026-12-08", "none", null, "2026-12-06", "2026-12-15"), ["2026-12-08"]);
  assert.deepEqual(eventDays("2026-12-08", "none", null, "2026-12-09", "2026-12-15"), []);
  assert.deepEqual(eventDays("2026-12-31", "monthly", 31, "2027-02-01", "2027-03-31"), ["2027-02-28", "2027-03-31"]);
});

test("an event's next day can be today, and a past one has none", () => {
  assert.equal(nextEventDay("2026-12-16", "weekly", null, today), today);
  assert.equal(nextEventDay("2026-12-15", "weekly", null, today), "2026-12-29");
  assert.equal(nextEventDay(today, "none", null, today), today);
  assert.equal(nextEventDay("2026-12-22", "none", null, today), null);
});

test("calendar weeks run Sunday to Saturday", () => {
  assert.deepEqual([weekOf(today)[0], weekOf(today)[6]], ["2026-12-20", "2026-12-26"]);
  assert.equal(weekOf("2026-12-20")[0], "2026-12-20");
  const dec = monthWeeks(today);
  assert.deepEqual([dec[0], dec.at(-1), dec.length], ["2026-11-29", "2027-01-02", 35]);
  assert.equal(monthWeeks("2026-02-10").length, 28); // starts on a Sunday
  assert.equal(monthWeeks("2026-08-31").length, 42);
});

test("changing month never skips a short one", () => {
  assert.equal(shiftMonth("2027-01-31", 1), "2027-02-01");
  assert.equal(shiftMonth("2027-01-31", -1), "2026-12-01");
});

test("quick add reads labels, dates and priority", () => {
  assert.deepEqual(parseQuickAdd("Call dentist #pers @fri !high", labels, today),
    { title: "Call dentist", label_id: "1", due: "2026-12-25", priority: 3 });
  assert.equal(parseQuickAdd("x #side-project", labels, today).label_id, "2");
  assert.equal(parseQuickAdd("x @wed", labels, today).due, "2026-12-30");
  assert.equal(parseQuickAdd("x @1/5", labels, today).due, "2027-01-05");
});

test("quick add reads times", () => {
  assert.deepEqual(parseQuickAdd("Dentist @fri @2:30pm", labels, today), { title: "Dentist", due: "2026-12-25", start_time: "14:30", end_time: undefined });
  assert.equal(parseQuickAdd("x @12am", labels, today).start_time, "00:00");
  assert.equal(parseQuickAdd("x @12pm", labels, today).start_time, "12:00");
  assert.equal(parseQuickAdd("x @9:05", labels, today).start_time, "09:05");
  const both = parseQuickAdd("x @11am-1:30pm", labels, today);
  assert.deepEqual([both.start_time, both.end_time], ["11:00", "13:30"]);
  for (const s of ["x @3", "x @13pm", "x @24:00", "x @9:75", "x @4pm-3pm"]) assert.deepEqual(parseQuickAdd(s, labels, today), { title: s });
});

test("quick add reads events", () => {
  assert.deepEqual(parseQuickAdd("Dentist @fri !event", labels, today), { title: "Dentist", kind: "event", due: "2026-12-25" });
});

test("quick add leaves everything else alone", () => {
  for (const s of ["Fix bug #42", "Email sam@home.com", "Ship it !", "Pay @2/30", "Ask @jo"])
    assert.deepEqual(parseQuickAdd(s, labels, today), { title: s });
});

/** What quick add makes of a line: title | date | time | repeat | guess. */
const said = (text: string, day = today) => {
  const p = parseQuickAdd(text, labels, day);
  return [p.title, p.due?.slice(5), p.start_time && p.start_time + (p.end_time ? `-${p.end_time}` : ""), p.repeat, p.guess].map((x) => x ?? "").join(" | ");
};
const reads = (cases: Record<string, string>) => { for (const [text, want] of Object.entries(cases)) assert.equal(said(text), want, text); };

test("plain words give dates", () => reads({
  "Buy milk tomorrow": "Buy milk | 12-24 |  |  | task",
  "Pay rent on Jan 1": "Pay rent | 01-01 |  |  | task",
  "Pay rent January 1st, 2028": "Pay rent | 01-01 |  |  | task",
  "Trip 5 March": "Trip | 03-05 |  |  | task",
  "Submit report by Friday": "Submit report | 12-25 |  |  | task",
  "Groceries next Friday": "Groceries | 01-01 |  |  | task",
  "Groceries this wed": "Groceries | 12-23 |  |  | task",
  "Groceries Wednesday": "Groceries | 12-30 |  |  | task",
  "Call the bank in 3 days": "Call the bank | 12-26 |  |  | task",
  "Renew passport in two months": "Renew passport | 02-23 |  |  | task",
  "Pay the bill on the 15th": "Pay the bill | 01-15 |  |  | task",
  "Checkup Friday, Jan 8 at 9am": "Checkup | 01-08 | 09:00 |  | event",
  "Checkup 1/5 at 9:30": "Checkup | 01-05 | 09:30 |  | event",
  "Checkup on Saturday the 2nd": "Checkup | 01-02 |  |  | task",
  "Checkup Monday 28th": "Checkup | 12-28 |  |  | task",
  "Tomorrow call mom": "Call mom | 12-24 |  |  | task",
  "Take out the trash tonight": "Take out the trash | 12-23 |  |  | task",
  "Run tomorrow morning": "Run in the morning | 12-24 |  |  | task",
}));

test("plain words give times", () => reads({
  "Dentist Friday at 3pm": "Dentist | 12-25 | 15:00 |  | event",
  "Dentist fri 3:30": "Dentist | 12-25 | 15:30 |  | event",
  "Dentist at 3 on Friday": "Dentist | 12-25 | 15:00 |  | event",
  "Lunch with Sam tomorrow 12 to 1": "Lunch with Sam | 12-24 | 12:00-13:00 |  | event",
  "Meeting on Friday at 3 p.m. with Sam": "Meeting with Sam | 12-25 | 15:00 |  | event",
  "Dinner at 7 tomorrow": "Dinner | 12-24 | 19:00 |  | event",
  "Standup at 9": "Standup |  | 09:00 |  | event",
  "Flight tomorrow at 6 in the morning": "Flight | 12-24 | 06:00 |  | event",
  "Movie tonight at 8": "Movie | 12-23 | 20:00 |  | event",
  "Class 11-1pm": "Class |  | 11:00-13:00 |  | event",
  "Class 3-4:30pm": "Class |  | 15:00-16:30 |  | event",
  "Work Monday 9 to 5": "Work | 12-28 | 09:00-17:00 |  | event",
  "Party Friday 7pm to 9": "Party | 12-25 | 19:00-21:00 |  | event",
  "Party Friday 10pm to 1am": "Party until 1am | 12-25 | 22:00 |  | event",
  "Class between 3 and 4pm": "Class |  | 15:00-16:00 |  | event",
  "Checkup tomorrow at noon for 45 minutes": "Checkup | 12-24 | 12:00-12:45 |  | event",
  "Checkup tomorrow at 2 for an hour": "Checkup | 12-24 | 14:00-15:00 |  | event",
}));

test("a time makes an event, unless it's something to do", () => reads({
  "Call mom at 3pm": "Call mom |  | 15:00 |  | task",
  "Report by 5pm tomorrow": "Report | 12-24 | 17:00 |  | task",
  "Remind me to stretch at 4pm": "Stretch |  | 16:00 |  | task",
  "Review budget 2-3pm": "Review budget |  | 14:00-15:00 |  | event",
}));

test("plain words give repeats", () => reads({
  "Yoga every Tuesday at 6": "Yoga | 12-29 | 18:00 | weekly | event",
  "Trash every wednesday": "Trash | 12-23 |  | weekly | task",
  "Church on Sundays at 10am": "Church | 12-27 | 10:00 | weekly | event",
  "Vitamins every day": "Vitamins |  |  | daily | task",
  "Vitamins every night at 9": "Vitamins |  | 21:00 | daily | event",
  "Standup every weekday at 9:15am": "Standup | 12-23 | 09:15 | weekdays | event",
  "Pay rent on the 1st of every month": "Pay rent | 01-01 |  | monthly | task",
  "Sam's birthday every March 5": "Sam's birthday | 03-05 |  | yearly | task",
  "Trash every other Friday": "Trash | 12-25 |  | biweekly | task",
  "Set out the bins every other Tuesday at 8:30pm": "Set out the bins | 12-29 | 20:30 | biweekly | task",
  "Yoga every second Thursday at 6": "Yoga | 12-24 | 18:00 | biweekly | event",
  "Water plants every 2 weeks": "Water plants |  |  | biweekly | task",
  "Payday every other week": "Payday |  |  | biweekly | task",
  "Payday fortnightly": "Payday |  |  | biweekly | task",
}));

test("plain words can be mixed with symbols", () => {
  assert.deepEqual(parseQuickAdd("Dentist Friday at 3pm #pers", labels, today), { title: "Dentist", label_id: "1", due: "2026-12-25", start_time: "15:00", guess: "event" });
  assert.equal(said("Dentist @1/5 at 3pm"), "Dentist | 01-05 | 15:00 |  | event");
  assert.deepEqual(parseQuickAdd("Dentist Friday at 3pm", labels, today, false), { title: "Dentist Friday at 3pm" });
});

test("ordinary words that look like dates or times stay in the title", () => {
  for (const s of [
    "Read chapters 3 to 5", "Meet at 10 Downing Street", "Buy 2 lamps at 5 dollars", "Buy 1/2 cup sugar", "Open 24/7", "Buy sun cream", "The cat sat down",
    "Call May", "March for science", "Friday's notes", "Black Friday deals", "Finish before Friday", "Finish before Friday at 5pm", "Write weekly report",
    "Gym Monday and Wednesday", "Gym Monday and Wednesday at 6pm", "Trip Jan 5 to 8", "Trip Friday to Sunday", "Water plants every 3 weeks",
    "Pay on 2/30", "Office on the 5th floor", "Work until 5pm", "Tomorrow", "Friday 3pm", "Buy 3 amps", "Take meds at 8am and 8pm", "Buy tickets for the 7pm show", "Fix step 2-3",
  ]) assert.deepEqual(parseQuickAdd(s, labels, today), { title: s });
});

test("every start of a line can be read while it's being typed", () => {
  const line = "Lunch with Sam every Friday, Jan 8th at 12:30 p.m. to 1:45 for 2 hours in the afternoon #work";
  for (let i = 0; i <= line.length; i++) parseQuickAdd(line.slice(0, i), labels, today);
});
