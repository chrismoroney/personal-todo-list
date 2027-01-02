import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import ICAL from "ical.js";
import { eventDays } from "./dates.ts";
import { backupFile, calendarFile, makeDownload } from "./download.ts";
import { cloudStore, demoStore } from "./store.ts";
import type { Label, Repeat, Task } from "./types.ts";

const now = new Date("2027-01-01T17:00:00Z");
const label: Label = { id: "l1", name: "Home, garden; etc", color: "#2563c9", created_at: "2026-01-01T00:00:00Z" };
const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, kind: "task", title: id, notes: "", label_id: null, due: null, start_time: null, end_time: null, priority: 0, repeat: "none", repeat_day: null,
  repeat_from: null, completed_at: null, remind_before: null, work_id: null, created_at: "2026-01-01T00:00:00Z", ...more,
});
const event = (id: string, due: string, more: Partial<Task> = {}) => task(id, { kind: "event", due, ...more });
const busy = event("busy", "2027-01-05", { title: "Secret merger", work_id: "abc#20270105" });

const write = (...tasks: Task[]) => calendarFile({ tasks, labels: [label] }, now, "America/New_York");
/** Reads a calendar file the way another app would. */
const read = (file: string) => new ICAL.Component(ICAL.parse(file) as unknown[]).getAllSubcomponents("vevent").map((c) => new ICAL.Event(c));
/** Every day that the events in a file fall on, up to a last day. */
function daysIn(file: string, to: string) {
  const days: string[] = [];
  for (const e of read(file)) {
    if (!e.isRecurring()) { days.push(e.startDate.toString().slice(0, 10)); continue; }
    const dates = e.iterator();
    for (let d = dates.next(); d && d.toString().slice(0, 10) <= to; d = dates.next()) days.push(d.toString().slice(0, 10));
  }
  return days.sort();
}

test("a backup has every row, a version and the date, and nothing from work or the account", () => {
  const rows = [event("dentist", "2027-01-04", { remind_before: 60 }), busy, ...Array.from({ length: 250 }, (_, i) => task(`done${i}`, { completed_at: "2026-12-01T00:00:00Z" }))];
  const text = backupFile({ tasks: rows.map((t) => ({ ...t, user_id: "me" })), labels: [{ ...label, user_id: "me" } as Label] }, now);
  const saved = JSON.parse(text);
  assert.deepEqual([saved.version, saved.created_at], [1, "2027-01-01T17:00:00.000Z"]);
  assert.deepEqual([saved.labels, saved.events.length, saved.todos.length], [[label], 1, 250]);
  const { work_id, ...dentist } = rows[0];
  assert.deepEqual(saved.events[0], dentist);
  assert.doesNotMatch(text, /Secret|work_id|user_id/);
});

test("a calendar file has only the person's own events", () => {
  const file = write(event("mine", "2027-01-04"), busy, task("to-do", { due: "2027-01-04" }));
  assert.deepEqual(read(file).map((e) => e.uid), ["mine"]);
  assert.doesNotMatch(file, /Secret/);
});

test("all-day events end the day after, even across a month or a clock change", () => {
  const file = write(event("a", "2027-01-31"), event("b", "2027-03-14"));
  assert.match(file, /DTSTART;VALUE=DATE:20270131\r\nDTEND;VALUE=DATE:20270201\r\n/);
  assert.deepEqual(read(file).map((e) => [e.startDate.isDate, e.startDate.toString(), e.endDate.toString()]),
    [[true, "2027-01-31", "2027-02-01"], [true, "2027-03-14", "2027-03-15"]]);
});

test("times stay as the clock on the wall", () => {
  const file = write(event("a", "2027-07-01", { start_time: "15:00", end_time: "16:30" }), event("b", "2027-07-01", { start_time: "09:05" }));
  assert.match(file, /DTSTART:20270701T150000\r\nDTEND:20270701T163000\r\n/);
  assert.match(file, /DTSTAMP:20270101T170000Z\r\n/);
  const [a, b] = read(file);
  assert.deepEqual([a.startDate.toString(), a.endDate.toString()], ["2027-07-01T15:00:00", "2027-07-01T16:30:00"]);
  assert.equal(a.startDate.zone, ICAL.Timezone.localTimezone);
  assert.equal(b.startDate.toString(), "2027-07-01T09:05:00");
  assert.equal(b.component.hasProperty("dtend"), false);
});

test("text comes back as it was, in lines of at most 75 bytes", () => {
  const title = "Lunch; Sam, Jo \\ Ann: \"yes\" \\n 🎂".repeat(6);
  const file = write(event("a", "2027-01-04", { title, notes: "One\r\nBEGIN:VEVENT\rthree\u0007", label_id: "l1" }));
  const [e, ...more] = read(file);
  assert.equal(more.length, 0);
  assert.equal(e.summary, title);
  assert.equal(e.description, "One\nBEGIN:VEVENT\nthree");
  assert.deepEqual(e.component.getFirstProperty("categories")!.getValues(), [label.name]);
  for (const line of file.split("\r\n")) {
    assert.ok(Buffer.byteLength(line) <= 75, line);
    assert.doesNotMatch(line, /[\r\n]/);
  }
});

test("repeats fall on the same days as in the planner", () => {
  const cases: [string, Repeat, number | null][] = [
    ["2027-01-04", "none", null], ["2027-01-04", "daily", null], ["2027-01-04", "weekly", null], ["2027-01-03", "biweekly", null],
    ["2027-01-06", "weekdays", null], ["2027-01-09", "weekdays", null], ["2027-01-10", "weekdays", null],
    ["2027-01-15", "monthly", 15], ["2027-01-15", "monthly", null], ["2027-01-28", "monthly", 28], ["2027-01-29", "monthly", 29], ["2027-01-30", "monthly", 30],
    ["2027-01-31", "monthly", 31], ["2027-02-28", "monthly", 30], ["2027-04-30", "monthly", 31], ["2027-04-10", "monthly", 31],
    ["2027-06-15", "yearly", 15], ["2028-02-29", "yearly", 29], ["2027-02-28", "yearly", 29], ["2027-02-28", "yearly", 28], ["2027-12-31", "yearly", 31], ["2027-06-10", "yearly", 15],
  ];
  for (const [due, repeat, repeat_day] of cases) for (const start_time of [null, "09:00"]) {
    const to = repeat === "yearly" ? "2037-12-31" : "2029-12-31";
    assert.deepEqual(daysIn(write(event("a", due, { repeat, repeat_day, start_time })), to), eventDays(due, repeat, repeat_day, due, to), `${repeat} from ${due}, day ${repeat_day}`);
  }
});

/** A database that gives at most `most` rows at a time, and can fail on one of the requests. */
function cloud(rows: { tasks: Task[]; labels: Label[] }, most: number, failOn = 0) {
  const sent: URL[] = [];
  const db = createClient("http://localhost", "key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push(url);
      if (sent.length === failOn) return Response.json({ message: "broken" }, { status: 400 });
      const q = url.searchParams;
      assert.equal(q.get("order"), "id.asc");
      const after = q.get("id")?.replace("gt.", "") ?? "";
      const all: (Task | Label)[] = url.pathname.endsWith("/tasks") ? rows.tasks.filter((t) => q.get("work_id") !== "is.null" || !t.work_id) : rows.labels;
      return Response.json(all.filter((r) => r.id > after).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, Math.min(most, Number(q.get("limit")))));
    } },
  });
  return { store: cloudStore(db), sent };
}
const many = [busy, ...Array.from({ length: 2300 }, (_, i) => task(`t${String(i).padStart(4, "0")}`, { completed_at: "2026-12-01T00:00:00Z" })), event("e", "2027-01-04")];

test("everything loads in pages, even if the server allows fewer rows at a time", async () => {
  for (const most of [1000, 300]) {
    const { store, sent } = cloud({ tasks: many, labels: [label] }, most);
    const saved = JSON.parse((await makeDownload("backup", store, now)).text);
    assert.deepEqual([saved.todos.length, new Set(saved.todos.map((t: Task) => t.id)).size, saved.events.length, saved.labels.length], [2300, 2300, 1, 1]);
    assert.ok(sent.every((u) => /\/(tasks|labels)$/.test(u.pathname))); // never the work calendar or its link
  }
});

test("there's no file if any page fails", async () => {
  // Three pages of tasks and an empty one, then one of labels and an empty one.
  for (let failOn = 1; failOn <= 6; failOn++) for (const choice of ["backup", "calendar"] as const)
    await assert.rejects(makeDownload(choice, cloud({ tasks: many, labels: [label] }, 1000, failOn).store, now), /no file was saved/);
});

test("demo mode downloads from the browser, and a calendar file needs an event", async () => {
  const kept = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } });
  try {
    const store = demoStore();
    await store.insert("tasks", task("done", { completed_at: "2026-12-01T00:00:00Z" }));
    await assert.rejects(makeDownload("calendar", store, now), /any events/);
    await store.insert("tasks", event("party", "2027-01-04"));
    const backup = await makeDownload("backup", store, now);
    assert.match(backup.name, /^planner-backup-\d{4}-\d\d-\d\d\.json$/);
    const saved = JSON.parse(backup.text);
    assert.deepEqual([saved.labels.length, saved.events.length, saved.todos.length], [4, 1, 1]);
    const calendar = await makeDownload("calendar", store, now);
    assert.match(calendar.name, /\.ics$/);
    assert.deepEqual(read(calendar.text).map((e) => e.summary), ["party"]);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
