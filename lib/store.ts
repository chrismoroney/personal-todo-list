import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { Unreachable, withRows } from "./queue.ts";
import type { Label, Task, WorkCalendar, WorkSettings } from "./types.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Null until both keys are set. The app then runs in demo mode. */
export const supabase = url && key ? createClient(url, key) : null;

export type Data = { tasks: Task[]; labels: Label[]; work?: WorkCalendar | null };
type Row = { id: string };

/** Any save may be tried again after it got through, so each one has to be safe to repeat. Throws Unreachable if the connection failed. */
export interface Store {
  load(): Promise<Data>;
  /** Every label, event and to-do, however long ago it was finished, without the work calendar's busy times. Throws if any of it can't be loaded. */
  loadAll(): Promise<{ tasks: Task[]; labels: Label[] }>;
  /** Adds a row, or does nothing if it's already there. */
  insert(table: "tasks" | "labels", row: Task | Label): Promise<void>;
  /** Adds the next task in a repeat, or does nothing if another device already did. */
  insertRepeat(task: Task): Promise<void>;
  patch(table: "tasks" | "labels", id: string, fields: Partial<Task> | Partial<Label>): Promise<void>;
  remove(table: "tasks" | "labels", id: string): Promise<void>;
  /**
   * Gets the latest busy times from the work calendar, or connects one. Says whether anything needs loading again.
   * Not there in demo mode, which has no server to fetch it.
   */
  checkWork?(settings?: WorkSettings): Promise<boolean>;
  renameWork?(workId: string, name: string, everyDate: boolean): Promise<void>;
  removeWork?(): Promise<void>;
}

const TASK = "id,kind,title,notes,label_id,due,start_time,end_time,priority,repeat,repeat_day,repeat_from,completed_at,remind_before,work_id,created_at";

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/** No reply at all, or one from something in between saying that it couldn't reach the database. */
const unreachable = (status: number) => status === 0 || status === 408 || (status >= 502 && status <= 504) || (status >= 520 && status <= 527);

export function cloudStore(db: NonNullable<typeof supabase>): Store {
  async function save(request: PromiseLike<{ error: { message: string; code: string } | null; status: number }>) {
    const { error, status } = await request;
    if (!error) return;
    // A sign-in that couldn't be renewed without a connection sends the save signed out, which the server turns down.
    if (unreachable(status) || (status === 401 && isAuthRetryableFetchError((await db.auth.getSession()).error))) throw new Unreachable(error.message);
    throw new Error(error.message.includes("labels_user_name") ? "You already have a label with that name." : error.message);
  }
  return {
    async load() {
      const open: Task[] = [];
      // The API returns at most 1,000 rows at a time.
      for (;;) {
        const { data, error } = await db.from("tasks").select(TASK).is("completed_at", null)
          .order("created_at").order("id").range(open.length, open.length + 999);
        check(error);
        open.push(...((data ?? []) as Task[]));
        if ((data ?? []).length < 1000) break;
      }
      const [done, labels, work] = await Promise.all([
        db.from("tasks").select(TASK).not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(200),
        db.from("labels").select("id,name,color,created_at").order("created_at").order("name"),
        db.from("work_calendars").select("name,all_day,checked_at,problem").maybeSingle(),
      ]);
      check(done.error);
      check(labels.error);
      check(work.error);
      return { tasks: [...open, ...((done.data ?? []) as Task[])], labels: (labels.data ?? []) as Label[], work: work.data as WorkCalendar | null };
    },
    async loadAll() {
      // Goes by id, so a row that changes on another device between pages can't be missed or come twice.
      async function all<T extends Row>(table: "tasks" | "labels", columns: string) {
        const rows: T[] = [];
        for (;;) {
          let page = db.from(table).select(columns).order("id").limit(1000);
          if (table === "tasks") page = page.is("work_id", null);
          if (rows.length) page = page.gt("id", rows[rows.length - 1].id);
          const { data, error } = await page;
          check(error);
          if (!data) throw new Error("No reply.");
          // A short page may only mean that the server allows fewer at a time, so go on until one is empty.
          if (!data.length) return rows;
          rows.push(...(data as unknown as T[]));
        }
      }
      const tasks = await all<Task>("tasks", TASK);
      return { tasks, labels: await all<Label>("labels", "id,name,color,created_at") };
    },
    async insert(table, row) {
      await save(db.from(table).upsert(row as never, { onConflict: "id", ignoreDuplicates: true }));
    },
    async insertRepeat(task) {
      await save(db.from("tasks").upsert(task, { onConflict: "repeat_from", ignoreDuplicates: true }).then((r) =>
        // This very task is there from an earlier try, but no longer linked to the one before it, which was deleted since.
        r.error?.code === "23505" && r.error.message.includes("tasks_pkey") ? { ...r, error: null } : r));
    },
    async patch(table, id, fields) {
      await save(db.from(table).update(fields as never).eq("id", id));
    },
    async remove(table, id) {
      await save(db.from(table).delete().eq("id", id));
    },
    async checkWork(settings) {
      const { data } = await db.auth.getSession();
      const response = await fetch("/api/work", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...settings }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Couldn't reach the server. Try again in a moment.");
      return !!result.changed;
    },
    async renameWork(workId, name, everyDate) {
      await save(db.rpc("rename_work", { block: workId, new_name: name, every_date: everyDate }));
    },
    async removeWork() {
      check((await db.rpc("remove_work_calendar")).error);
    },
  };
}

const DEMO_KEY = "todo-demo";

/** Demo mode: everything stays in this browser. */
export function demoStore(): Store {
  const at = "2026-01-01T00:00:00Z";
  const read = (): Data => {
    const saved = localStorage.getItem(DEMO_KEY);
    if (saved) return JSON.parse(saved);
    const names = [["Work", "#2563c9"], ["Personal", "#b8328a"], ["Exercise", "#1d8a4e"], ["Misc", "#75706a"]];
    return { tasks: [], labels: names.map(([name, color]) => ({ id: `demo-${name}`, name, color, created_at: at })) };
  };
  const write = (change: (d: Data) => void) => {
    const d = read();
    change(d);
    localStorage.setItem(DEMO_KEY, JSON.stringify(d));
  };
  return {
    async load() { return read(); },
    async loadAll() {
      const { tasks, labels } = read();
      return { tasks: tasks.filter((t) => !t.work_id), labels };
    },
    async insert(table, row) { write((d) => { (d[table] as Row[]) = withRows<Row>(d[table], row); }); },
    async insertRepeat(task) {
      write((d) => { if (!d.tasks.some((t) => t.repeat_from === task.repeat_from)) d.tasks = withRows(d.tasks, task); });
    },
    async patch(table, id, fields) {
      write((d) => { Object.assign((d[table] as Row[]).find((r) => r.id === id) ?? {}, fields); });
    },
    async remove(table, id) {
      write((d) => {
        if (table === "tasks") d.tasks = d.tasks.filter((t) => t.id !== id);
        else {
          d.labels = d.labels.filter((l) => l.id !== id);
          d.tasks.forEach((t) => { if (t.label_id === id) t.label_id = null; });
        }
      });
    },
  };
}
