import { friendlyTime, toDate } from "@/lib/dates";
import type { Label, Task } from "@/lib/types";

/** An event or to-do on a day. `later` marks a to-do's coming repeat, which isn't saved yet. */
export type Item = { task: Task; later: boolean };

const MONTH_LIMIT = 3;

export const isEvent = (t: Task) => t.kind === "event";

/** "2 events, 1 to-do" */
export function tally(items: Item[]) {
  const events = items.filter((i) => isEvent(i.task)).length;
  const todos = items.length - events;
  return [events && `${events} ${events === 1 ? "event" : "events"}`, todos && `${todos} ${todos === 1 ? "to-do" : "to-dos"}`].filter(Boolean).join(", ") || "nothing planned";
}

/** Up to four marks: bars for events, circles for to-dos. */
export function Dots({ items, color }: { items: Item[]; color: (t: Task) => string | undefined }) {
  return (
    <span className="dots" aria-hidden="true">
      {items.slice(0, 4).map(({ task: t }) => <i key={t.id} className={isEvent(t) ? "ev" : undefined} style={{ background: color(t), opacity: t.completed_at ? 0.35 : 1 }} />)}
    </span>
  );
}

/** Whole weeks laid out as a grid. Phones get a list for a week and dots for a month. */
export function Calendar({ mode, days, month, today, items, overlaps, labelOf, onDay, onEdit, onToggle }: {
  mode: "week" | "month"; days: string[];
  /** YYYY-MM. Days outside it are dimmed in month mode. */
  month: string;
  today: string; items: Map<string, Item[]>; overlaps: (t: Task) => Task[]; labelOf: Map<string, Label>;
  onDay: (day: string) => void; onEdit: (t: Task) => void; onToggle: (t: Task) => void;
}) {
  const color = (t: Task) => labelOf.get(t.label_id ?? "")?.color;
  return (
    <div className={`cal ${mode}`}>
      {mode === "month" && days.slice(0, 7).map((d) => (
        <span key={d} className="dow" aria-hidden="true">{toDate(d).toLocaleDateString(undefined, { weekday: "short" })}</span>
      ))}
      {days.map((d) => {
        const all = items.get(d) ?? [];
        // "1 more" takes as much room as the task it would hide.
        const some = mode === "week" || all.length <= MONTH_LIMIT + 1 ? all : all.slice(0, MONTH_LIMIT);
        const full = toDate(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
        return (
          <section key={d} className={mode === "month" && !d.startsWith(month) ? "cell outside" : "cell"}>
            <button className="date" aria-current={d === today ? "date" : undefined} onClick={() => onDay(d)}
              aria-label={`${full}, ${tally(all)}`}>
              {mode === "week" && <span>{toDate(d).toLocaleDateString(undefined, { weekday: "short" })}</span>}
              <b>{toDate(d).getDate()}</b>
            </button>
            {mode === "month" && <Dots items={all} color={color} />}
            <ul>
              {some.map(({ task: t, later }) => {
                const name = t.start_time ? `${friendlyTime(t.start_time)} ${t.title}` : t.title;
                if (isEvent(t)) {
                  const clash = overlaps(t).map((o) => o.title).join(", ");
                  return (
                    <li key={t.id} className={d < today ? "event past" : "event"} style={{ "--c": color(t) } as React.CSSProperties}>
                      <button className="item" title={clash ? `${name}\nOverlaps ${clash}` : name} onClick={() => onEdit(t)}>
                        {clash && <b className="mark" aria-hidden="true">!</b>}
                        <span>{name}</span><span className="sr">, event{clash && `, overlaps ${clash}`}</span>
                      </button>
                    </li>
                  );
                }
                const late = !later && !t.completed_at && d < today;
                const state = later ? "later" : t.completed_at ? "isdone" : late ? "late" : undefined;
                return (
                  <li key={t.id} className={state}>
                    {!later && (
                      <label className="check"><input type="checkbox" checked={!!t.completed_at} style={mode === "month" ? { borderColor: color(t) } : undefined} onChange={() => onToggle(t)} aria-label={`Done: ${t.title}`} /></label>
                    )}
                    <button className="item" title={name} onClick={() => onEdit(t)}>
                      {/* In a month the checkbox carries the label color, to leave room for the title. */}
                      {(mode === "week" || later) && <i style={{ background: color(t) }} />}
                      <span>{name}</span>
                      {later && <span className="sr">, coming repeat</span>}
                      {late && <span className="sr">, overdue</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {all.length > some.length && <button className="more" onClick={() => onDay(d)}>{all.length - some.length} more</button>}
          </section>
        );
      })}
    </div>
  );
}
