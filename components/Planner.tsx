"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { overlapsOf, overlapsOn, timedEvents } from "@/lib/overlaps";
import { addDays, comingRepeats, eventDays, friendlyDay, friendlyTime, isRealDay, monthWeeks, moveTo, nextDue, nextEventDay, shiftMonth, skipOnce, toDate, toDay, weekOf } from "@/lib/dates";
import { parseQuickAdd } from "@/lib/parse";
import { saveAll, withRows } from "@/lib/queue";
import { supabase, type Store } from "@/lib/store";
import type { Kind, Label, Task } from "@/lib/types";
import { usePlanner } from "@/lib/usePlanner";
import { Calendar, Dots, isEvent, tally, type Item } from "./Calendar";
import { EditLabels, EditTask } from "./Dialogs";
import { DownloadData } from "./Download";
import { Filters } from "./Filters";
import { MoveMenu, PickDate, moveButtonId } from "./Move";
import { Overlaps } from "./Overlaps";
import { NameWork, WorkSetup } from "./Work";
import { Fields, KindSwitch, PRIORITIES, REPEATS, reminderName, type Details } from "./Fields";

type View = "today" | "week" | "month" | "upcoming" | "all" | "done" | "day";
type Group = { title: string; tasks: Task[]; late?: boolean; later?: boolean };
type Toast = { text: string; undo?: () => void };

/** The current local date and time (HH:MM), kept right while the page stays open. */
function useNow() {
  const read = () => { const d = new Date(); return `${toDay(d)} ${d.toTimeString().slice(0, 5)}`; };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const tick = () => setNow(read());
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return now.split(" ");
}

/** Opens the iPhone app's reminder settings. Only there inside that app. */
const remindersButton = () =>
  (window as { webkit?: { messageHandlers?: { reminders?: { postMessage: (message: null) => void } } } }).webkit?.messageHandlers?.reminders;

/** The iPhone widget links to ?view=week, ?view=month, or ?day=2026-12-31 with an optional &task=id. */
function readLink(today: string): { view: View; day: string; task: string | null } {
  const q = new URLSearchParams(location.search);
  const view = q.get("view");
  const day = q.get("day") ?? "";
  const task = q.get("task");
  if (isRealDay(day) && day !== today) return { view: "day", day, task };
  return { view: view === "week" || view === "month" ? view : "today", day: today, task };
}

const byUrgency = (a: Task, b: Task) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.start_time ?? "99").localeCompare(b.start_time ?? "99") || b.priority - a.priority || a.created_at.localeCompare(b.created_at);

/** All-day events first, then by start time. */
const byTime = (a: Task, b: Task) => (a.start_time ?? "").localeCompare(b.start_time ?? "") || a.created_at.localeCompare(b.created_at);
const byDay = (a: Task, b: Task) => a.due!.localeCompare(b.due!) || Number(isEvent(b)) - Number(isEvent(a)) || (isEvent(a) ? byTime(a, b) : 0);

/** A repeat needs a date to count from, and monthly and yearly ones remember their day of the month. */
function schedule(due: string | null, repeat: Task["repeat"], today: string) {
  const day = repeat === "none" ? due : due ?? today;
  const anchored = repeat === "monthly" || repeat === "yearly";
  return { due: day, repeat, repeat_day: anchored && day ? toDate(day).getDate() : null };
}

/** A time needs a date, an end has to come after its start, and a reminder needs a time to count back from. */
function timing(due: string | null, start: string | null, end: string | null, remind: number | null, today: string) {
  return { due: start ? due ?? today : due, start_time: start, end_time: start && end && end > start ? end : null, remind_before: start ? remind : null };
}

export function Planner({ store, email, demo }: { store: Store; email?: string; demo: boolean }) {
  const { data, error, clearError, waiting, problem, saving, change, reload, retry, discard } = usePlanner(store);
  const [today, time] = useNow();
  const [link] = useState(() => readLink(today));
  const [view, setView] = useState<View>(link.view);
  const [day, setDay] = useState(link.day);
  const [filter, setFilter] = useState<string | null>(null);
  const [only, setOnly] = useState<Kind | null>(null);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Partial<Details>>({});
  /** Off when someone wants "Friday" to stay in the title. Comes back on with the next one. */
  const [plain, setPlain] = useState(true);
  const [editing, setEditing] = useState<string | null>(link.task);
  /** The to-do that's getting a date from the Move menu's Pick a date. */
  const [picking, setPicking] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [workOpen, setWorkOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [adding, setAdding] = useState(false);
  const addBox = useRef<HTMLInputElement>(null);
  const addForm = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  /** The to-do that was just moved, or whose date window just closed. */
  const refocus = useRef<string | null>(null);

  // A moved to-do can change places or leave the list, and would take the keyboard's place on the page with it.
  useEffect(() => {
    if (!refocus.current) return;
    (document.getElementById(moveButtonId(refocus.current)) ?? title.current)?.focus({ preventScroll: true });
    refocus.current = null;
  });

  // Follow a link once, so that reloading the page later doesn't open it again.
  useEffect(() => { if (location.search) history.replaceState(null, "", location.pathname); }, []);

  // Phones hide the add details when not in use. Wait for the click to finish before
  // hiding them, or the list would move out from under the finger.
  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (!addForm.current?.contains(e.target as Node)) setAdding(false); };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const labels = useMemo(() => data?.labels ?? [], [data]);
  const labelOf = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const open = useMemo(() => tasks.filter((t) => !t.completed_at).sort(byUrgency), [tasks]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of open) if (t.label_id) m.set(t.label_id, (m.get(t.label_id) ?? 0) + 1);
    return m;
  }, [open]);

  // Looks a year ahead at everything, including what the filters hide.
  const lastDay = addDays(today, 366);
  const timed = useMemo(() => timedEvents(tasks, today, addDays(today, 366)), [tasks, today]);

  const calendar = view === "week" || view === "month";

  // What quick add will use unless the person picks something else.
  const { title: newTitle, guess, ...typed } = useMemo(() => parseQuickAdd(text, labels, today, plain), [text, labels, today, plain]);
  const kind = picked.kind ?? typed.kind ?? only ?? guess ?? "task";
  const defaults: Details = {
    kind,
    label_id: filter,
    due: view === "today" ? today : view === "day" ? day : calendar ? (day < today ? today : day) : view === "upcoming" ? addDays(today, 1) : kind === "event" ? today : null,
    start_time: null,
    end_time: null,
    priority: 0,
    repeat: "none",
    remind_before: null,
  };
  // What's picked by hand wins over what's typed.
  const details: Details = { ...defaults, ...typed, ...picked, kind };

  const summary = [
    kind === "event" ? "Event" : "To-do",
    details.due || details.start_time ? friendlyDay(details.due ?? today, today) : "",
    details.start_time && friendlyTime(details.start_time, details.end_time),
    details.repeat !== "none" && REPEATS[details.repeat],
    details.start_time && details.remind_before !== null && `reminder ${reminderName(details.remind_before).toLowerCase()}`,
    labelOf.get(details.label_id ?? "")?.name,
    kind === "task" && details.priority > 0 && `${PRIORITIES[details.priority]} priority`,
  ].filter(Boolean).join(", ");

  const clashes = useMemo(() => {
    if (!newTitle || details.kind !== "event" || !details.start_time) return [];
    const { due, start_time, end_time, repeat } = details;
    return overlapsOf({ due: due ?? today, start_time, end_time, repeat, repeat_day: null }, timed, today, lastDay);
  }, [!newTitle, details.kind, details.due, details.start_time, details.end_time, details.repeat, timed, today]);

  /** A day as it reads inside a sentence. */
  const dayInText = (d: string) => friendlyDay(d, today).replace(/^To/, "to");

  // ---- Changes ----
  // What a change shows can be put on top of a newly loaded list that already has it, so adding skips rows that are there.
  const putTask = (t: Task) =>
    change((d) => ({ ...d, tasks: withRows(d.tasks, t) }), () => store.insert("tasks", t));
  const patchTask = (id: string, f: Partial<Task>) =>
    change((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...f } : t)) }), () => store.patch("tasks", id, f));
  const dropTask = (id: string) =>
    change((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== id) }), () => store.remove("tasks", id));

  function type(value: string) {
    setText(value);
    if (!value.trim()) setPlain(true);
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle) return addBox.current?.focus();
    const v = details;
    const event = v.kind === "event";
    const when = timing(v.due ?? (event ? today : null), v.start_time, v.end_time, v.remind_before, today);
    const task: Task = {
      id: crypto.randomUUID(), kind: v.kind, title: newTitle.slice(0, 500), notes: "", label_id: v.label_id, priority: event ? 0 : v.priority,
      ...when, ...schedule(when.due, v.repeat, today), repeat_from: null, completed_at: null, work_id: null, created_at: new Date().toISOString(),
    };
    putTask(task);
    type("");
    setPicked({});
    setToast({ text: `${event ? "Event" : "To-do"} added for ${task.due ? dayInText(task.due) : "any time"}${task.start_time ? `, ${friendlyTime(task.start_time, task.end_time)}` : ""}`, undo: () => dropTask(task.id) });
    addBox.current?.focus();
  }

  function complete(t: Task) {
    const done = { completed_at: new Date().toISOString() };
    const due = t.due && nextDue(t.due, t.repeat, today, t.repeat_day);
    if (due) {
      const next: Task = { ...t, id: crypto.randomUUID(), due, repeat_from: t.id, created_at: done.completed_at };
      // Save the next one first, so a dropped connection can't end the repeat.
      change((d) => ({ ...d, tasks: d.tasks.some((x) => x.repeat_from === t.id) ? d.tasks : withRows(d.tasks, next) }), () => store.insertRepeat(next));
    }
    patchTask(t.id, done);
    setToast({ text: due ? `Done. Next one: ${friendlyDay(due, today)}` : "Done", undo: () => reopen(t.id) });
  }

  // Undo can run after later edits, so it looks at the current list.
  const latest = useRef(tasks);
  latest.current = tasks;
  function reopen(id: string) {
    patchTask(id, { completed_at: null });
    const next = latest.current.find((t) => t.repeat_from === id && !t.completed_at);
    if (next) dropTask(next.id);
  }

  const toggle = (t: Task) => (t.completed_at ? reopen(t.id) : complete(t));

  function skip(t: Task) {
    const dates = skipOnce(t, today);
    if (!dates) return;
    patchTask(t.id, dates.skipped);
    setToast({ text: `Skipped. Next one: ${friendlyDay(dates.skipped.due, today)}`, undo: () => patchTask(t.id, dates.original) });
  }

  function remove(t: Task) {
    dropTask(t.id);
    setEditing(null);
    setToast({ text: isEvent(t) ? "Event deleted" : "To-do deleted", undo: () => putTask(t) });
  }

  /** Moves to-dos to a day, and keeps any repeats on their usual days. */
  function move(list: Task[], to: string, text: string) {
    const moves = list.map((t) => ({ id: t.id, ...moveTo(t, to, today) }));
    const created_at = new Date().toISOString();
    const added = moves.flatMap(({ next }, i): Task[] => (next ? [{ ...list[i], ...next, id: crypto.randomUUID(), repeat_from: null, created_at }] : []));
    /** Gives each to-do its new or original dates. */
    const show = (all: Task[], which: "moved" | "original") => {
      const dates = new Map(moves.map((m) => [m.id, m[which]]));
      return all.map((t) => ({ ...t, ...dates.get(t.id) }));
    };
    const save = (which: "moved" | "original") => saveAll(moves.map((m) => store.patch("tasks", m.id, m[which])));
    // As when finishing one, save the coming repeats first and remove them last, so a dropped connection can't end a repeat.
    change((d) => ({ ...d, tasks: withRows(show(d.tasks, "moved"), ...added) }), async () => {
      await saveAll(added.map((t) => store.insert("tasks", t)));
      await save("moved");
    });
    setToast({
      text,
      undo: () => change((d) => ({ ...d, tasks: show(d.tasks.filter((t) => !added.some((a) => a.id === t.id)), "original") }), async () => {
        await save("original");
        await saveAll(added.map((t) => store.remove("tasks", t.id)));
      }),
    });
  }

  const moveAllToToday = (late: Task[]) => move(late, today, `${late.length} to-do${late.length === 1 ? "" : "s"} moved to today`);

  function moveOne(t: Task, to: string) {
    const { next } = moveTo(t, to, today);
    move([t], to, `Moved to ${dayInText(to)}${next ? `. Next repeat: ${friendlyDay(next.due!, today)}` : ""}`);
    setPicking(null);
    refocus.current = t.id;
  }

  /** Signing out would lose anything that isn't saved. */
  function signOut() {
    if (waiting) setToast({ text: problem ? "Save or discard your changes, then sign out." : "Still saving. Sign out in a moment." });
    else supabase?.auth.signOut({ scope: "local" });
  }

  // ---- What's on screen ----
  const q = search.trim().toLowerCase();
  const wanted = (t: Task) => (!filter || t.label_id === filter) && (!only || (only === "event") === isEvent(t));
  const todos = open.filter((t) => wanted(t) && !isEvent(t));
  const events = open.filter((t) => wanted(t) && isEvent(t) && t.due);
  /** Each event on its next day from a date on. Ones that are over drop out. */
  const eventsFrom = (from: string) => {
    const seen = new Set<string>();
    return events.flatMap((t) => {
      const due = nextEventDay(t.due!, t.repeat, t.repeat_day, from);
      return due ? [{ ...t, due }] : [];
    }).sort(byDay).filter((t) => {
      // A repeating work meeting is saved once for each date, so keep only its next one.
      const series = t.work_id?.split("#")[0];
      if (!series) return true;
      return !seen.has(series) && !!seen.add(series);
    });
  };
  const ahead = eventsFrom(today);
  const eventsToday = ahead.filter((t) => t.due === today);
  const finished = tasks.filter((t) => t.completed_at && wanted(t)).sort((a, b) => b.completed_at!.localeCompare(a.completed_at!));

  /** Everything on each day in a range: events, open to-dos, their coming repeats, then finished ones. */
  function itemsBetween(from: string, to: string) {
    const items = new Map<string, Item[]>();
    const put = (d: string, task: Task, later = false) => {
      if (d >= from && d <= to) items.set(d, [...(items.get(d) ?? []), { task, later }]);
    };
    for (const t of [...events].sort(byTime)) for (const d of eventDays(t.due!, t.repeat, t.repeat_day, from, to)) put(d, { ...t, due: d });
    for (const t of todos) if (t.due) put(t.due, t);
    for (const t of todos) if (t.due) for (const d of comingRepeats(t.due, t.repeat, today, t.repeat_day, from, to)) put(d, t, true);
    for (const t of finished) if (t.due) put(t.due, t);
    return items;
  }

  const days = view === "week" ? weekOf(day) : view === "month" ? monthWeeks(day) : [];
  const later = [...eventsFrom(addDays(today, 1)), ...todos.filter((t) => t.due && t.due > today)].sort(byDay);
  let heading: string;
  let groups: Group[];
  let empty: string;

  if (q) {
    const hit = (t: Task) => `${t.title}\n${t.notes}`.toLowerCase().includes(q);
    heading = "Search results";
    const past = events.filter((t) => t.due! < today && !ahead.some((a) => a.id === t.id)).reverse();
    groups = [
      { title: "Events", tasks: ahead.filter(hit) },
      { title: "To-dos", tasks: todos.filter(hit) },
      { title: "Past events", tasks: past.filter(hit) },
      { title: "Done", tasks: finished.filter(hit) },
    ];
    empty = "Nothing matches that search.";
  } else if (view === "today") {
    heading = "Today";
    groups = [
      { title: "Events", tasks: eventsToday },
      { title: "Overdue", late: true, tasks: todos.filter((t) => t.due && t.due < today) },
      { title: "To-dos", tasks: todos.filter((t) => t.due === today) },
    ];
    empty = "Nothing planned today. Add something above, or check what's coming up.";
  } else if (view === "day") {
    heading = friendlyDay(day, today);
    const items = itemsBetween(day, day).get(day) ?? [];
    const pick = (f: (i: Item) => boolean) => items.filter(f).map((i) => i.task);
    groups = [
      { title: "Events", tasks: pick((i) => isEvent(i.task)) },
      { title: "To-dos", tasks: pick((i) => !isEvent(i.task) && !i.later && !i.task.completed_at) },
      { title: "Coming repeats", later: true, tasks: pick((i) => i.later) },
      { title: "Done", tasks: pick((i) => !!i.task.completed_at) },
    ];
    empty = "Nothing planned for this day.";
  } else if (calendar) {
    heading = view === "month"
      ? toDate(day).toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).formatRange(toDate(days[0]), toDate(days[6]));
    groups = [{ title: "No date", tasks: todos.filter((t) => !t.due) }];
    empty = "";
  } else if (view === "upcoming") {
    heading = "Upcoming";
    groups = [...new Set(later.map((t) => t.due!))].map((d) => ({ title: friendlyDay(d, today), tasks: later.filter((t) => t.due === d) }));
    empty = "Nothing scheduled after today.";
  } else if (view === "all") {
    heading = "Everything ahead";
    groups = [
      { title: "Events", tasks: ahead },
      ...labels.map((l) => ({ title: l.name, tasks: todos.filter((t) => t.label_id === l.id) })),
      { title: "No label", tasks: todos.filter((t) => !t.label_id || !labelOf.has(t.label_id)) },
    ];
    empty = only === "event" ? "No events ahead." : "Nothing ahead.";
  } else {
    heading = "Done";
    const days = [...new Set(finished.map((t) => toDay(new Date(t.completed_at!))))];
    groups = days.map((d) => ({ title: friendlyDay(d, today), tasks: finished.filter((t) => toDay(new Date(t.completed_at!)) === d) }));
    empty = "To-dos you finish will show up here.";
  }
  groups = groups.filter((g) => g.tasks.length);

  const tabs: [View, string, number?][] = [
    ["today", "Today", eventsToday.length + todos.filter((t) => t.due && t.due <= today).length],
    ["week", "Week"],
    ["month", "Month"],
    ["upcoming", "Upcoming", later.length],
    ["all", "All", ahead.length + todos.length],
    ["done", "Done"],
  ];
  const go = (v: View, d = today) => { setView(v); setDay(d); setSearch(""); setPicked({}); };
  /** Step the calendar. Landing on the current week or month lands on today. */
  function page(n: number) {
    const to = n === 0 ? today : view === "week" ? addDays(day, 7 * n) : shiftMonth(day, n);
    const now = view === "week" ? weekOf(to).includes(today) : to.slice(0, 7) === today.slice(0, 7);
    go(view, now ? today : to);
  }
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const weekItems = itemsBetween(week[0], week[6]);
  const reminders = remindersButton();
  const edited = tasks.find((t) => t.id === editing);
  const dated = open.find((t) => t.id === picking);

  if (!data) {
    return (
      <div className="loading">
        <p>{error || "Loading your tasks…"}</p>
        {error && <button className="primary" onClick={() => { clearError(); reload(); }}>Try again</button>}
      </div>
    );
  }

  return (
    <>
      <header>
        <div className="wrap">
          <div className="top">
            <h1>{toDate(today).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h1>
            {reminders && <button className="plain end" onClick={() => reminders.postMessage(null)}>Reminders</button>}
            {email && <button className="plain" title={email} onClick={signOut}>Sign out</button>}
          </div>
          <div className="week">
            {week.map((d) => {
              const items = (weekItems.get(d) ?? []).filter((i) => !i.later && !i.task.completed_at);
              const on = !q && (view === "day" ? day === d : view === "today" && d === today);
              return (
                <button key={d} aria-pressed={on} onClick={() => (d === today ? go("today") : go("day", d))}
                  aria-label={`${toDate(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${tally(items)}`}>
                  <span>{toDate(d).toLocaleDateString(undefined, { weekday: "short" })}</span>
                  <b>{toDate(d).getDate()}</b>
                  <Dots items={items} color={(t) => labelOf.get(t.label_id ?? "")?.color} />
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="wrap">
        {demo && <p className="demo">Demo mode: events and to-dos are saved only in this browser. Follow the README to connect your database.</p>}

        <form className="add" ref={addForm} data-open={adding || !!text} onFocus={() => setAdding(true)} onSubmit={add}>
          <div className="addrow">
            <input id="add-title" ref={addBox} aria-label={kind === "event" ? "New event" : "New to-do"} placeholder={kind === "event" ? "Add an event" : "Add a to-do"} autoComplete="off" maxLength={600}
              value={text} onChange={(e) => type(e.target.value)} />
            <button className="primary">Add</button>
          </div>
          {newTitle && (guess || newTitle !== text.trim().replace(/\s+/g, " ")) ? (
            <div className="understood">
              <p role="status"><b>{newTitle}</b> {summary}</p>
              {guess && <button type="button" onClick={() => setPlain(false)}>Keep my words</button>}
            </div>
          ) : <p className="hint">{kind === "event" ? "Try “Dentist Friday at 3pm #personal”" : "Try “Pay rent on the 1st #personal”"}</p>}
          <Overlaps found={clashes} today={today} dated={details.repeat !== "none"} />
          <KindSwitch id="add" value={kind} onChange={(kind) => setPicked((p) => ({ ...p, kind }))} />
          <Fields id="add" value={details} labels={labels} onChange={(v) => setPicked((p) => ({ ...p, ...v }))} />
        </form>

        <div className="bar">
          <nav aria-label="Views">
            {/* Moving between day, week and month keeps your place. */}
            {tabs.map(([v, name, n]) => (
              <button key={v} aria-current={!q && view === v ? "page" : undefined} onClick={() => go(v, v === "week" || v === "month" ? day : today)}>{name}{n ? <small>{n}</small> : null}</button>
            ))}
          </nav>
          <input id="search" type="search" aria-label="Search events and to-dos" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <Filters kind={only} label={filter} labels={labels} onKind={setOnly} onLabel={setFilter} onEditLabels={() => setManaging(true)} />

        {calendar && !q ? (
          <div className="calbox">
            <div className="calbar">
              <h2 ref={title} tabIndex={-1} aria-live="polite">{heading}</h2>
              <button className="quiet" onClick={() => page(0)}>Today</button>
              <button className="quiet" aria-label={`Previous ${view}`} onClick={() => page(-1)}>‹</button>
              <button className="quiet" aria-label={`Next ${view}`} onClick={() => page(1)}>›</button>
            </div>
            <Calendar mode={view} days={days} month={day.slice(0, 7)} today={today} items={itemsBetween(days[0], days[days.length - 1])}
              overlaps={(t) => overlapsOn(t.due!, t, timed)} labelOf={labelOf} onDay={(d) => go("day", d)} onEdit={(t) => setEditing(t.id)} onToggle={toggle} />
          </div>
        ) : <h2 ref={title} tabIndex={-1}>{heading}</h2>}
        {groups.length === 0 && empty && <p className="empty">{empty}</p>}
        {groups.map((g) => (
          <section key={g.title}>
            {g.late ? (
              <div className="latebar">
                <h3 className="bad">{g.title}</h3>
                <button className="quiet" onClick={() => moveAllToToday(g.tasks)}>Move all to today</button>
              </div>
            ) : g.title && <h3>{g.title}</h3>}
            <ul className="tasks">
              {g.tasks.map((t) => (
                <Row key={t.id} task={t} label={labelOf.get(t.label_id ?? "")} today={today} time={time} overlaps={isEvent(t) ? overlapsOn(t.due!, t, timed) : []}
                  onToggle={g.later ? undefined : () => toggle(t)} onEdit={() => setEditing(t.id)}
                  move={isEvent(t) || t.completed_at || g.later ? undefined : <MoveMenu task={t} today={today} onMove={(d) => moveOne(t, d)} onPick={() => setPicking(t.id)} />} />
              ))}
            </ul>
          </section>
        ))}
        {view === "done" && !q && groups.length > 0 && <p className="hint">Shows your 200 most recent.</p>}
        <p className="foot">
          {store.checkWork && <button className="plain" onClick={() => setWorkOpen(true)}>{!data.work ? "Connect your work calendar" : data.work.problem ? "Work calendar needs a look" : "Work calendar"}</button>}
          <button className="plain" onClick={() => setDownloading(true)}>Download my data</button>
        </p>
      </main>

      {edited?.work_id && (
        <NameWork key={edited.id} task={edited} usual={data.work?.name ?? ""} today={today} onClose={() => setEditing(null)}
          onSave={(name, everyDate) => {
            const series = edited.work_id!.split("#")[0];
            const named = (t: Task) => (everyDate ? t.work_id?.split("#")[0] === series : t.id === edited.id);
            // Without a name it goes back to one only the database knows, so load that.
            change((d) => (name ? { ...d, tasks: d.tasks.map((t) => (named(t) ? { ...t, title: name } : t)) } : d),
              () => store.renameWork!(edited.work_id!, name, everyDate));
            if (!name) reload();
            setEditing(null);
          }} />
      )}
      {workOpen && (
        <WorkSetup work={data.work ?? null} onClose={() => setWorkOpen(false)}
          onSave={async (settings) => { await store.checkWork!(settings); reload(); setToast({ text: data.work ? "Work calendar updated" : "Work calendar connected" }); }}
          onRemove={async () => { await store.removeWork!(); reload(); setToast({ text: "Work calendar removed" }); }} />
      )}
      {downloading && <DownloadData store={store} unsaved={waiting > 0} inApp={!!reminders} onClose={() => setDownloading(false)} />}
      {edited && !edited.work_id && (
        <EditTask key={edited.id} task={edited} labels={labels} onClose={() => setEditing(null)} onDelete={() => remove(edited)}
          today={today} overlaps={(slot) => overlapsOf(slot, timed, today, lastDay)}
          onToggle={() => { toggle(edited); setEditing(null); }}
          onSkip={!isEvent(edited) && !edited.completed_at && skipOnce(edited, today) ? () => { skip(edited); setEditing(null); } : undefined}
          onSave={(f) => {
            const next = { ...f, ...timing(f.due ?? (f.kind === "event" ? today : null), f.start_time ?? null, f.end_time ?? null, f.remind_before ?? null, today) };
            const moved = next.due !== edited.due || f.repeat !== edited.repeat;
            patchTask(edited.id, moved ? { ...next, ...schedule(next.due, f.repeat ?? "none", today) } : next);
            setEditing(null);
          }} />
      )}
      {dated && (
        <PickDate key={dated.id} task={dated} today={today} onMove={(d) => moveOne(dated, d)}
          onClose={() => { setPicking(null); refocus.current = dated.id; }} />
      )}
      {managing && (
        <EditLabels labels={labels} counts={counts} onClose={() => setManaging(false)}
          onAdd={(name, color) => {
            const l: Label = { id: crypto.randomUUID(), name, color, created_at: new Date().toISOString() };
            change((d) => ({ ...d, labels: withRows(d.labels, l) }), () => store.insert("labels", l));
          }}
          onPatch={(id, f) => change((d) => ({ ...d, labels: d.labels.map((l) => (l.id === id ? { ...l, ...f } : l)) }), () => store.patch("labels", id, f))}
          onDelete={(id) => {
            if (filter === id) setFilter(null);
            setPicked({});
            change((d) => ({
              ...d,
              labels: d.labels.filter((l) => l.id !== id),
              tasks: d.tasks.map((t) => (t.label_id === id ? { ...t, label_id: null } : t)),
            }), () => store.remove("labels", id));
          }} />
      )}

      <div className="toast" role="status">
        {problem && (
          <p>
            <span>
              {problem.refused !== null && `The server refused a change: ${problem.refused.replace(/\.$/, "")}. `}
              {waiting === 1 ? "1 change isn’t saved yet." : `${waiting} changes aren’t saved yet.`}
              {problem.refused === null && " Check your connection."}
            </span>
            <button disabled={saving} onClick={retry}>{saving ? "Saving…" : "Try again"}</button>
            <button disabled={saving} onClick={() => { discard(); setToast(null); }}>Discard</button>
          </p>
        )}
        {error
          ? <p>{error}<button onClick={clearError}>Dismiss</button></p>
          : toast && <p>{toast.text}{toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</p>}
      </div>
    </>
  );
}

function Row({ task: t, label, today, time, overlaps, onToggle, onEdit, move }: {
  task: Task; label?: Label; today: string; time: string; overlaps: Task[]; onToggle?: () => void; onEdit: () => void; /** The Move button, only for an open to-do. */ move?: React.ReactNode;
}) {
  const event = isEvent(t);
  const past = event && (t.due! < today || (t.due === today && !!t.end_time && t.end_time <= time));
  const late = !event && !t.completed_at && t.due && t.due < today;
  return (
    <li className={event ? (past ? "event past" : "event") : t.completed_at ? "isdone" : undefined} style={event ? { "--c": label?.color } as React.CSSProperties : undefined}>
      {event ? <span className="stripe" /> : onToggle && <label className="check"><input type="checkbox" checked={!!t.completed_at} onChange={onToggle} aria-label={`Done: ${t.title}`} /></label>}
      <button className="task" onClick={onEdit}>
        <strong>{t.title}{event && <span className="sr">, event</span>}</strong>
        {t.notes && <span className="notes">{t.notes}</span>}
        <span className="meta">
          {label && <span><i style={{ background: label.color }} />{label.name}</span>}
          {t.due && <span className={late ? "bad" : undefined}>{friendlyDay(t.due, today)}{t.start_time && `, ${friendlyTime(t.start_time, t.end_time)}`}{past && t.due === today && ", ended"}</span>}
          {!past && overlaps.length > 0 && <span className="bad">Overlaps {overlaps[0].title}{overlaps.length > 1 && ` and ${overlaps.length - 1} more`}</span>}
          {t.priority > 0 && <span className={t.priority === 3 ? "high" : undefined}>{PRIORITIES[t.priority]} priority</span>}
          {t.repeat !== "none" && <span>{REPEATS[t.repeat]}</span>}
        </span>
      </button>
      {move}
    </li>
  );
}
