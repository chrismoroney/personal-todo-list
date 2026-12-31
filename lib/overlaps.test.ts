import assert from "node:assert/strict";
import { test } from "node:test";
import { overlapsOf, timedEvents } from "./overlaps.ts";
import type { Task } from "./types.ts";

const from = "2027-01-01", to = "2027-12-31";
const event = (title: string, due: string, start_time: string | null, end_time: string | null = null, more: Partial<Task> = {}): Task => ({
  id: title, kind: "event", title, notes: "", label_id: null, due, start_time, end_time, priority: 0, repeat: "none", repeat_day: null,
  repeat_from: null, completed_at: null, remind_before: null, work_id: null, created_at: "", ...more,
});
const hits = (slot: Task, others: Task[]) => overlapsOf(slot, timedEvents(others, from, to), from, to).map((o) => `${o.day} ${o.task.title}`);

test("events overlap when they share time, not when one starts as the other ends", () => {
  const others = [event("before", "2027-01-07", "13:00", "14:00"), event("during", "2027-01-07", "14:30", "14:45"), event("over", "2027-01-07", "12:00", "17:00"), event("after", "2027-01-07", "15:00", "16:00"), event("next day", "2027-01-08", "14:00", "15:00")];
  assert.deepEqual(hits(event("new", "2027-01-07", "14:00", "15:00"), others), ["2027-01-07 over", "2027-01-07 during"]);
});

test("without an end an event counts as an hour, and stops at midnight", () => {
  assert.deepEqual(hits(event("new", "2027-01-07", "14:00"), [event("a", "2027-01-07", "14:59"), event("b", "2027-01-07", "15:00"), event("c", "2027-01-07", "13:01")]), ["2027-01-07 c", "2027-01-07 a"]);
  assert.deepEqual(hits(event("new", "2027-01-07", "23:30"), [event("a", "2027-01-07", "23:50"), event("b", "2027-01-08", "00:00")]), ["2027-01-07 a"]);
});

test("all-day events, to-dos and the event itself don't count", () => {
  const mine = event("mine", "2027-01-07", "14:00");
  assert.deepEqual(hits(mine, [mine, event("holiday", "2027-01-07", null), event("call", "2027-01-07", "14:00", null, { kind: "task" })]), []);
  assert.deepEqual(hits(event("all day", "2027-01-07", null), [mine]), []);
});

test("repeats are checked on every date", () => {
  const weekly = event("class", "2026-12-30", "10:00", "11:00", { repeat: "weekly" });
  const biweekly = event("sync", "2027-01-06", "10:30", "10:55", { repeat: "biweekly" });
  assert.deepEqual(hits(event("new", "2027-01-20", "10:45"), [weekly, biweekly]), ["2027-01-20 class", "2027-01-20 sync"]);
  assert.deepEqual(hits(weekly, [weekly, biweekly]).slice(0, 2), ["2027-01-06 sync", "2027-01-20 sync"]);
});
