import type { Kind, Label, Repeat } from "@/lib/types";

export type Details = {
  kind: Kind; label_id: string | null; due: string | null; start_time: string | null; end_time: string | null; priority: number; repeat: Repeat;
  remind_before: number | null;
};

export const PRIORITIES = ["No priority", "Low", "Medium", "High"];
export const REPEATS: Record<Repeat, string> = {
  none: "Doesn't repeat", daily: "Every day", weekdays: "Every weekday", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month", yearly: "Every year",
};

/** Minutes before the start. "Phone setting" leaves it to the iPhone app's Reminders screen. */
export const REMINDERS: [number | null, string][] = [
  [null, "Phone setting"], [0, "At the time"], [10, "10 minutes before"], [30, "30 minutes before"],
  [60, "1 hour before"], [120, "2 hours before"], [1440, "1 day before"],
];
export const reminderName = (minutes: number | null) => REMINDERS.find(([m]) => m === minutes)?.[1] ?? `${minutes} minutes before`;

const KINDS: Record<Kind, string> = { task: "To-do", event: "Event" };

/** Switches between something to check off and something that happens. */
export function KindSwitch({ id, value, onChange }: { id: string; value: Kind; onChange: (kind: Kind) => void }) {
  return (
    <div className="kinds" role="radiogroup" aria-label="Type">
      {(Object.keys(KINDS) as Kind[]).map((k) => (
        <label key={k}><input type="radio" name={`${id}-kind`} checked={value === k} onChange={() => onChange(k)} /><span>{KINDS[k]}</span></label>
      ))}
    </div>
  );
}

/** Label, date, time, priority and repeat controls, shared by quick add and the edit window. */
export function Fields({ id, value, labels, onChange }: {
  id: string; value: Details; labels: Label[]; onChange: (v: Partial<Details>) => void;
}) {
  const event = value.kind === "event";
  return (
    <div className="fields">
      <label>Label
        <select id={`${id}-label`} value={value.label_id ?? ""} onChange={(e) => onChange({ label_id: e.target.value || null })}>
          <option value="">No label</option>
          {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      <label>{event ? "Date" : "Due"}
        <input id={`${id}-due`} type="date" required={event} value={value.due ?? ""} onChange={(e) => onChange(e.target.value ? { due: e.target.value } : { due: null, start_time: null, end_time: null, remind_before: null })} />
      </label>
      <label>Starts
        <input id={`${id}-start`} type="time" value={value.start_time ?? ""} onChange={(e) => onChange(e.target.value ? { start_time: e.target.value } : { start_time: null, end_time: null, remind_before: null })} />
      </label>
      <label>Ends
        <input id={`${id}-end`} type="time" value={value.end_time ?? ""} min={value.start_time ?? undefined} disabled={!value.start_time}
          onChange={(e) => onChange({ end_time: e.target.value || null })} />
      </label>
      {!event && <label>Priority
        <select id={`${id}-priority`} value={value.priority} onChange={(e) => onChange({ priority: Number(e.target.value) })}>
          {PRIORITIES.map((p, i) => <option key={p} value={i}>{p}</option>)}
        </select>
      </label>}
      {value.start_time && <label>Reminder
        <select id={`${id}-remind`} value={value.remind_before ?? ""} onChange={(e) => onChange({ remind_before: e.target.value === "" ? null : Number(e.target.value) })}>
          {REMINDERS.map(([m, name]) => <option key={name} value={m ?? ""}>{name}</option>)}
        </select>
      </label>}
      <label>Repeat
        <select id={`${id}-repeat`} value={value.repeat} onChange={(e) => onChange({ repeat: e.target.value as Repeat })}>
          {Object.entries(REPEATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
    </div>
  );
}
