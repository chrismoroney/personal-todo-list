import { createClient } from "@supabase/supabase-js";
import type { Label, Task, WorkCalendar, WorkSettings } from "./types.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Null until both keys are set. The app then runs in demo mode. */
export const supabase = url && key ? createClient(url, key) : null;

export type Data = { tasks: Task[]; labels: Label[]; work?: WorkCalendar | null };
type Row = { id: string };

export interface Store {
  load(): Promise<Data>;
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

export function cloudStore(db: NonNullable<typeof supabase>): Store {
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
    async insert(table, row) {
      check((await db.from(table).insert(row as never)).error);
    },
    async insertRepeat(task) {
      check((await db.from("tasks").upsert(task, { onConflict: "repeat_from", ignoreDuplicates: true })).error);
    },
    async patch(table, id, fields) {
      check((await db.from(table).update(fields as never).eq("id", id)).error);
    },
    async remove(table, id) {
      check((await db.from(table).delete().eq("id", id)).error);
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
      check((await db.rpc("rename_work", { block: workId, new_name: name, every_date: everyDate })).error);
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
    async insert(table, row) { write((d) => { (d[table] as Row[]).push(row); }); },
    async insertRepeat(task) {
      write((d) => { if (!d.tasks.some((t) => t.repeat_from === task.repeat_from)) d.tasks.push(task); });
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
