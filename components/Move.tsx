"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { moveChoices, toDate } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Modal } from "./Dialogs";

export const moveButtonId = (id: string) => `move-${id}`;

/** A button that opens a menu of days to move a to-do to. */
export function MoveMenu({ task, today, onMove, onPick }: { task: Task; today: string; onMove: (day: string) => void; onPick: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = () => [...(menu.current?.querySelectorAll("button") ?? [])];

  useLayoutEffect(() => {
    if (!open || !menu.current) return;
    // Opens upward when it would run off the bottom of the screen, if there's room above.
    const { bottom, height } = menu.current.getBoundingClientRect();
    menu.current.classList.toggle("up", bottom > window.innerHeight && button.current!.getBoundingClientRect().top > height);
    items()[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [open]);

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key !== "ArrowDown") return;
      setOpen(true);
    } else if (e.key === "Tab") {
      // From the button, the browser then goes on to what's before or after it.
      return close();
    } else if (e.key === "Escape") {
      close();
    } else {
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      const to = ({ ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 } as Record<string, number>)[e.key];
      if (to === undefined) return;
      all.at(to % all.length)?.focus();
    }
    e.preventDefault();
  }

  return (
    // Safari doesn't say where focus went after a tap, so only a known place outside closes the menu.
    <div className="move" ref={box} onKeyDown={onKeyDown} onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="button" ref={button} id={moveButtonId(task.id)} className="quiet" aria-haspopup="menu" aria-expanded={open} aria-label={`Move ${task.title}`}
        onClick={() => (open ? close() : setOpen(true))}>Move</button>
      {open && (
        <div className="menu" ref={menu} role="menu" aria-label={`Move ${task.title}`}>
          {moveChoices(task.due, today).map(({ name, day }) => (
            <button type="button" key={name} role="menuitem" tabIndex={-1} onClick={() => { close(); onMove(day); }}>
              {name} <small>{toDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</small>
            </button>
          ))}
          <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="dialog" onClick={() => { close(); onPick(); }}>Pick a date</button>
        </div>
      )}
    </div>
  );
}

/** Asks for any other day. */
export function PickDate({ task, today, onMove, onClose }: { task: Task; today: string; onMove: (day: string) => void; onClose: () => void }) {
  const [day, setDay] = useState(task.due && task.due > today ? task.due : today);
  return (
    <Modal title="Move to-do" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onMove(day); }}>
        <p className="moving">{task.title}</p>
        <label>New date<input id="move-date" type="date" required min={today} max="9999-12-31" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <div className="actions">
          <span className="gap" />
          <button type="button" className="quiet" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={day === task.due}>Move</button>
        </div>
      </form>
    </Modal>
  );
}
