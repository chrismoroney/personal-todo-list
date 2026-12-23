import assert from "node:assert/strict";
import { test } from "node:test";
import { nextDue } from "./dates.ts";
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

test("quick add reads labels, dates and priority", () => {
  assert.deepEqual(parseQuickAdd("Call dentist #pers @fri !high", labels, today),
    { title: "Call dentist", label_id: "1", due: "2026-12-25", priority: 3 });
  assert.equal(parseQuickAdd("x #side-project", labels, today).label_id, "2");
  assert.equal(parseQuickAdd("x @wed", labels, today).due, "2026-12-30");
  assert.equal(parseQuickAdd("x @1/5", labels, today).due, "2027-01-05");
});

test("quick add leaves everything else alone", () => {
  for (const s of ["Fix bug #42", "Email sam@home.com", "Ship it !", "Pay @2/30", "Ask @jo"])
    assert.deepEqual(parseQuickAdd(s, labels, today), { title: s });
});
