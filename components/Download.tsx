import { useEffect, useRef, useState } from "react";
import type { Choice } from "@/lib/download";
import type { Store } from "@/lib/store";
import { Modal } from "./Dialogs";

const CHOICES: { choice: Choice; name: string; about: string; button: string }[] = [
  { choice: "backup", name: "Backup", about: "Every event, to-do and label in one JSON file, including everything you’ve finished.", button: "Save backup" },
  { choice: "calendar", name: "Calendar file", about: "Your events in an .ics file that other calendar apps can open. To-dos aren’t in it.", button: "Save calendar file" },
];

/** Saves the person's data as a file, made right here in the browser. */
export function DownloadData({ store, unsaved, inApp, onClose }: {
  store: Store; /** Some changes aren't saved yet, so a file would miss them. */ unsaved: boolean; /** In the iPhone app, which can't save files. */ inApp: boolean; onClose: () => void;
}) {
  const [making, setMaking] = useState<Choice | null>(null);
  const [message, setMessage] = useState({ text: "", bad: false });
  // Closing the window calls off a download that's still loading.
  const open = useRef(false);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  async function save(choice: Choice) {
    setMaking(choice);
    setMessage({ text: "", bad: false });
    try {
      // The calendar package is big, so it loads only when it's needed.
      const { makeDownload } = await import("@/lib/download").catch(() => { throw new Error("Couldn’t start the download. Check your connection and try again."); });
      const file = await makeDownload(choice, store);
      if (!open.current) return;
      const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage({ text: `Your browser is saving ${file.name}.`, bad: false });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Something went wrong. Try again.", bad: true });
    }
    setMaking(null);
  }

  const blocked = inApp ? "The iPhone app can’t save files. Open your planner in Safari to download your data."
    : unsaved ? "Some changes aren’t saved yet. Close this and wait for them to save, or try them again, then come back." : "";
  return (
    <Modal title="Download my data" onClose={onClose}>
      {blocked && <p role="status">{blocked}</p>}
      <ul className="downloads">
        {CHOICES.map(({ choice, name, about, button }) => (
          <li key={choice}>
            <div><h3>{name}</h3><p className="hint">{about}</p></div>
            <button type="button" className="quiet" disabled={!!blocked || !!making} onClick={() => save(choice)}>{making === choice ? "Loading…" : button}</button>
          </li>
        ))}
      </ul>
      <p className="hint">Busy times from a work calendar are left out. Keep the files somewhere private, since anyone who has them can read them.</p>
      <p role={message.bad ? "alert" : "status"} className={message.bad ? "bad" : undefined}>{message.text}</p>
      <div className="actions">
        <span className="gap" />
        <button type="button" className="quiet" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
