import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { SaveQueue, Unreachable, saveAll, withRows } from "./queue.ts";
import { cloudStore, type Data } from "./store.ts";
import type { Task } from "./types.ts";

const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, kind: "task", title: id, notes: "", label_id: null, due: null, start_time: null, end_time: null, priority: 0, repeat: "none", repeat_day: null,
  repeat_from: null, completed_at: null, remind_before: null, work_id: null, created_at: "", ...more,
});
const settle = () => new Promise((done) => setTimeout(done, 5));

/** A server with a connection that can drop before a save arrives, or after it lands but before the reply. */
function fake(...start: Task[]) {
  const server = {
    rows: start, tries: [] as string[], loads: 0, mode: "ok" as "ok" | "down" | "reply lost" | "refuse",
    async load(): Promise<Data> {
      server.loads++;
      if (server.mode === "down") throw new Unreachable("no connection");
      return { tasks: structuredClone(server.rows), labels: [] };
    },
    async save(name: string, apply: () => void) {
      const mode = server.mode;
      server.tries.push(name);
      await null;
      if (mode === "down") throw new Unreachable("no connection");
      if (mode === "refuse") throw new Error("title too long");
      apply();
      if (mode === "reply lost") throw new Unreachable("no reply");
    },
  };
  const queue = new SaveQueue(server);
  const add = (t: Task) => queue.change((d) => ({ ...d, tasks: withRows(d.tasks, t) }), () => server.save(`add ${t.id}`, () => { server.rows = withRows(server.rows, t); }));
  const rename = (id: string, title: string) => {
    const edit = (list: Task[]) => list.map((t) => (t.id === id ? { ...t, title } : t));
    queue.change((d) => ({ ...d, tasks: edit(d.tasks) }), () => server.save(`rename ${id}`, () => { server.rows = edit(server.rows); }));
  };
  const shown = () => queue.getState().data?.tasks.map((t) => t.title);
  const saved = () => server.rows.map((t) => t.title);
  return { server, queue, add, rename, shown, saved };
}

async function opened(...start: Task[]) {
  const f = fake(...start);
  f.queue.reload();
  await settle();
  return f;
}

test("a failed change stays on screen, later ones wait behind it, and trying again saves them in order", async () => {
  const { server, queue, add, rename, shown, saved } = await opened(task("old"));
  server.mode = "down";
  add(task("a"));
  await settle();
  assert.deepEqual(queue.getState().problem, { refused: null });
  server.mode = "ok";
  rename("a", "a2");
  add(task("b"));
  await settle();
  assert.deepEqual(server.tries, ["add a"]);
  assert.deepEqual(shown(), ["old", "a2", "b"]);
  assert.equal(queue.getState().waiting, 3);
  queue.retry();
  assert.equal(queue.getState().saving, true);
  await settle();
  assert.deepEqual(server.tries, ["add a", "add a", "rename a", "add b"]);
  assert.deepEqual(saved(), ["old", "a2", "b"]);
  assert.deepEqual([queue.getState().waiting, queue.getState().problem], [0, null]);
});

test("a reload keeps waiting changes on top, and brings in changes from elsewhere", async () => {
  const { server, queue, add, rename, shown } = await opened(task("old"));
  server.mode = "down";
  rename("old", "edited");
  add(task("a"));
  await settle();
  server.mode = "ok";
  server.rows = [...server.rows, task("elsewhere")];
  queue.reload();
  await settle();
  assert.deepEqual(shown(), ["edited", "elsewhere", "a"]);
  assert.deepEqual(server.tries, ["rename old"]);
});

test("a change made during a load isn't hidden by it", async () => {
  const { queue, add, shown, saved } = await opened();
  queue.reload();
  add(task("a"));
  await settle();
  assert.deepEqual([shown(), saved()], [["a"], ["a"]]);
});

test("a save whose reply was lost isn't shown or saved twice", async () => {
  const { server, queue, add, shown, saved } = await opened();
  server.mode = "reply lost";
  add(task("a"));
  await settle();
  server.mode = "ok";
  queue.reload();
  await settle();
  assert.deepEqual(shown(), ["a"]);
  queue.retry();
  await settle();
  assert.deepEqual([shown(), saved()], [["a"], ["a"]]);
  assert.equal(queue.getState().problem, null);
});

test("coming back online tries once, and only after a connection problem", async () => {
  const { server, queue, add, saved } = await opened();
  server.mode = "down";
  add(task("a"));
  await settle();
  queue.online();
  await settle();
  assert.equal(server.tries.length, 2);
  server.mode = "refuse";
  queue.online();
  await settle();
  assert.deepEqual(queue.getState().problem, { refused: "title too long" });
  server.mode = "ok";
  queue.online();
  await settle();
  assert.equal(server.tries.length, 3);
  queue.retry();
  await settle();
  assert.deepEqual(saved(), ["a"]);
});

test("coming back online during a save that then fails still gets its one try", async () => {
  const { server, queue, add, saved } = await opened();
  server.mode = "down";
  add(task("a"));
  server.mode = "ok";
  queue.online();
  await settle();
  assert.deepEqual([server.tries.length, saved()], [2, ["a"]]);
});

test("discarding drops what's waiting and reloads, even if one had landed", async () => {
  const { server, queue, add, shown } = await opened();
  server.mode = "reply lost";
  add(task("a"));
  add(task("b"));
  await settle();
  server.mode = "ok";
  queue.discard();
  assert.deepEqual(shown(), []);
  await settle();
  assert.deepEqual(shown(), ["a"]);
  assert.deepEqual([queue.getState().waiting, queue.getState().problem, server.tries.length], [0, null, 1]);
});

test("a failed load says so, and the next good one clears it", async () => {
  const { server, queue } = await opened();
  server.mode = "down";
  queue.reload();
  await settle();
  assert.match(queue.getState().error, /load/);
  server.mode = "ok";
  queue.reload();
  await settle();
  assert.equal(queue.getState().error, "");
});

test("saving several waits for all of them, and a refusal counts over a lost connection", async () => {
  let finished = false;
  const slow = settle().then(() => { finished = true; });
  await assert.rejects(saveAll([Promise.reject(new Unreachable("gone")), slow, Promise.reject(new Error("no"))]), /^Error: no$/);
  assert.equal(finished, true);
});

/** The real store, with made-up replies from Supabase. */
function cloud(status: number, body: object | null = null) {
  const sent: Request[] = [];
  const db = createClient("http://localhost", "key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      sent.push(new Request(url, init));
      if (!status) throw new TypeError("Failed to fetch");
      return new Response(body && JSON.stringify(body), { status });
    } },
  });
  return { store: cloudStore(db), sent };
}

test("adding a row asks the database to skip one that's already there", async () => {
  const { store, sent } = cloud(201);
  await store.insert("tasks", task("a"));
  await store.insertRepeat(task("b", { repeat_from: "a" }));
  assert.deepEqual(sent.map((r) => new URL(r.url).searchParams.get("on_conflict")), ["id", "repeat_from"]);
  for (const r of sent) assert.match(r.headers.get("prefer")!, /resolution=ignore-duplicates/);
});

test("a repeat that was saved and then unlinked counts as saved", async () => {
  const clash = (name: string) => cloud(409, { code: "23505", message: `duplicate key value violates unique constraint "${name}"` }).store;
  await clash("tasks_pkey").insertRepeat(task("b", { repeat_from: "a" }));
  await assert.rejects(clash("labels_user_name").patch("labels", "a", { name: "Work" }), /already have a label/);
});

test("only connection problems count as unreachable", async () => {
  for (const status of [0, 503, 504]) await assert.rejects(cloud(status, { message: "x" }).store.patch("tasks", "a", {}), Unreachable);
  for (const status of [400, 401, 403, 409, 500]) await assert.rejects(cloud(status, { message: "x" }).store.patch("tasks", "a", {}), (e) => !(e instanceof Unreachable));
});
