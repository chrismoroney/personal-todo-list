import assert from "node:assert/strict";
import { test } from "node:test";
import { comingRepeats, eventDays, monthWeeks, nextDue, nextEventDay, shiftMonth, weekOf } from "./dates.ts";
import { parseQuickAdd } from "./parse.ts";

const today = "2026-12-23"; // a Wednesday
const labels = ["Work", "Personal", "Side Project"].map((name, i) => ({ id: String(i), name, color: "", created_at: "" }));

test("repeats land on the right day", () => {
  assert.equal(nextDue("2026-12-23", "daily", today, null), "2026-12-24");
  assert.equal(nextDue("2026-12-25", "weekdays", today, null), "2026-12-28");
  assert.equal(nextDue("2026-12-23", "weekly", today, null), "2026-12-30");
  assert.equal(nextDue("2026-12-23", "none", today, null), null);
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
