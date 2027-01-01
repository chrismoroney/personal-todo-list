"use client";
import { useEffect, useRef, useState } from "react";
import type { Overlap, Slot } from "@/lib/overlaps";
import type { Label, Task } from "@/lib/types";
import { Fields, KindSwitch } from "./Fields";
import { Overlaps } from "./Overlaps";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function EditTask({ task, labels, today, overlaps, onSave, onToggle, onSkip, onDelete, onClose }: {
  task: Task; labels: Label[]; today: string; overlaps: (slot: Slot) => Overlap[]; onSave: (fields: Partial<Task>) => void; onToggle: () => void; /** Only for an open to-do that repeats. */ onSkip?: () => void; onDelete: () => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(task);
  const [changed, setChanged] = useState(false);
  const set = (v: Partial<Task>) => { setDraft((d) => ({ ...d, ...v })); setChanged(true); };
  const event = draft.kind === "event";
  const moved = draft.due !== task.due || draft.repeat !== task.repeat;
  const clashes = event ? overlaps(moved ? { ...draft, repeat_day: null } : draft) : [];
  return (
    <Modal title={event ? "Edit event" : "Edit to-do"} onClose={onClose}>
      {/* Events pass by themselves, so only a to-do can be marked done. Off once something is edited, so those edits can't be lost. */}
      {!event && (
        <div className="toggle">
          <button type="button" className="quiet" disabled={changed} onClick={onToggle}>{task.completed_at ? "Mark not done" : "Mark done"}</button>
          {onSkip && <button type="button" className="quiet" disabled={changed} onClick={onSkip}>Skip this time</button>}
        </div>
      )}
      <form onSubmit={(e) => {
        e.preventDefault();
        const title = draft.title.trim();
        if (!title) return;
        const { kind, notes, label_id, due, start_time, end_time, priority, repeat, remind_before } = draft;
        onSave({ kind, title, notes, label_id, due, start_time, end_time, priority: event ? 0 : priority, repeat, remind_before });
      }}>
        {!task.completed_at && <KindSwitch id="edit" value={draft.kind ?? "task"} onChange={(kind) => set({ kind })} />}
        <label>{event ? "Event" : "To-do"}<input id="edit-title" value={draft.title} maxLength={500} required onChange={(e) => set({ title: e.target.value })} /></label>
        <Fields id="edit" value={draft} labels={labels} onChange={set} />
        <Overlaps found={clashes} today={today} dated={draft.repeat !== "none"} />
        <label>Notes<textarea id="edit-notes" rows={4} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        <div className="actions">
          <button type="button" className="quiet bad" onClick={onDelete}>Delete</button>
          <span className="gap" />
          <button type="button" className="quiet" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

const COLORS = ["#2563c9", "#b8328a", "#1d8a4e", "#75706a", "#c8431f", "#7447c4", "#0d7f8c", "#9a6a00"];

export function EditLabels({ labels, counts, onAdd, onPatch, onDelete, onClose }: {
  labels: Label[]; counts: Map<string, number>;
  onAdd: (name: string, color: string) => void; onPatch: (id: string, f: Partial<Label>) => void;
  onDelete: (id: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState("");
  const taken = (n: string, except?: string) =>
    labels.some((l) => l.id !== except && l.name.toLowerCase() === n.toLowerCase());

  return (
    <Modal title="Labels" onClose={onClose}>
      <ul className="labels">
        {labels.map((l) => (
          <li key={l.id}>
            <input type="color" aria-label={`Color for ${l.name}`} defaultValue={l.color}
              onBlur={(e) => e.target.value !== l.color && onPatch(l.id, { color: e.target.value })} />
            <input aria-label={`Name of ${l.name}`} defaultValue={l.name} maxLength={40}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={(e) => {
                const n = e.target.value.trim();
                if (n === l.name) return;
                if (!n || taken(n, l.id)) {
                  e.target.value = l.name;
                  setError(n ? `You already have a label called ${n}.` : "A label needs a name.");
                  return;
                }
                setError("");
                onPatch(l.id, { name: n });
              }} />
            {asking === l.id
              ? <button type="button" className="quiet bad" onClick={() => onDelete(l.id)}>
                  Delete{counts.get(l.id) ? `, keep ${counts.get(l.id)} open` : "?"}
                </button>
              : <button type="button" className="quiet" aria-label={`Delete ${l.name}`} onClick={() => setAsking(l.id)}>Delete</button>}
          </li>
        ))}
      </ul>
      <form className="newlabel" onSubmit={(e) => {
        e.preventDefault();
        const n = name.trim();
        if (!n) return;
        if (taken(n)) return setError(`You already have a label called ${n}.`);
        setError("");
        onAdd(n, COLORS.find((c) => !labels.some((l) => l.color === c)) ?? COLORS[labels.length % COLORS.length]);
        setName("");
      }}>
        <input id="new-label" aria-label="New label name" placeholder="New label" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button className="primary">Add</button>
      </form>
      {error && <p role="alert" className="bad">{error}</p>}
      <p className="hint">Deleting a label keeps its events and to-dos.</p>
      <div className="actions"><span className="gap" /><button type="button" className="quiet" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
