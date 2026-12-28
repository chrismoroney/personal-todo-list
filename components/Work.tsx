import { useState } from "react";
import { friendlyDay, friendlyTime } from "@/lib/dates";
import type { Task, WorkCalendar, WorkSettings } from "@/lib/types";
import { Modal } from "./Dialogs";

const USUAL = "Work meeting";

/** One date of a repeating meeting, so a name could go on every date. */
const repeats = (t: Task) => t.work_id!.includes("#");

/** A busy time from work. Outlook sets when it is, so only its name can be changed. */
export function NameWork({ task, usual, today, onSave, onClose }: {
  task: Task; usual: string; today: string; onSave: (name: string, everyDate: boolean) => void; onClose: () => void;
}) {
  const [name, setName] = useState(task.title === usual ? "" : task.title);
  const [every, setEvery] = useState(false);
  return (
    <Modal title="Work event" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(name.trim(), every); }}>
        <p>{friendlyDay(task.due!, today)}, {task.start_time ? friendlyTime(task.start_time, task.end_time) : "all day"}</p>
        <label>Your name for it<input id="work-title" value={name} placeholder={usual} maxLength={500} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        {repeats(task) && (
          <div className="kinds" role="radiogroup" aria-label="Which dates to name">
            <label><input type="radio" name="work-dates" checked={!every} onChange={() => setEvery(false)} /><span>Just this one</span></label>
            <label><input type="radio" name="work-dates" checked={every} onChange={() => setEvery(true)} /><span>Every date</span></label>
          </div>
        )}
        <p className="hint">The time comes from Outlook and can’t be changed here. Leave the name empty to go back to the usual one.</p>
        <div className="actions">
          <span className="gap" />
          <button type="button" className="quiet" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

/** Connects a work calendar by its Outlook link, or changes one that's connected. */
export function WorkSetup({ work, onSave, onRemove, onClose }: {
  work: WorkCalendar | null; onSave: (settings: WorkSettings) => Promise<void>; onRemove: () => Promise<void>; onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState(work?.name ?? USUAL);
  const [allDay, setAllDay] = useState(work?.all_day ?? false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await job(); onClose(); } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Work calendar" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        run(() => onSave({ ...(url.trim() && { url: url.trim() }), name: name.trim() || USUAL, all_day: allDay }));
      }}>
        {work
          ? <p className={work.problem ? "bad" : "hint"}>{work.problem ?? `Last checked ${new Date(work.checked_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`}</p>
          : <p className="hint">Adds the times you’re busy in Outlook as events. Free and tentative times are left out, and nothing in Outlook changes.</p>}
        <label>{work ? "New Outlook calendar link" : "Outlook calendar link (ends in .ics)"}
          {/* Hidden like a password: anyone with the link can see when you're busy. */}
          <input id="work-link" type="password" value={url} required={!work} autoComplete="off" placeholder={work ? "Leave empty to keep the one you have" : "https://outlook…"} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label>Call busy times<input id="work-name" value={name} maxLength={200} placeholder={USUAL} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <label className="tick"><input id="work-allday" type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />Include busy times that last all day, such as holidays</label>
        {error && <p role="alert" className="bad">{error}</p>}
        <div className="actions">
          {work && (asking
            ? <button type="button" className="quiet bad" disabled={busy} onClick={() => run(onRemove)}>Remove its events and names</button>
            : <button type="button" className="quiet bad" disabled={busy} onClick={() => setAsking(true)}>Disconnect</button>)}
          <span className="gap" />
          <button type="button" className="quiet" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? "Checking…" : work ? "Save" : "Connect"}</button>
        </div>
      </form>
    </Modal>
  );
}
