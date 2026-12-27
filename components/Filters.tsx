import { useRef, useState } from "react";
import type { Kind, Label } from "@/lib/types";

type Panel = "kind" | "label";

/** Two buttons that name what's showing. Tapping one opens its choices, and picking one closes them again. */
export function Filters({ kind, label, labels, onKind, onLabel, onEditLabels }: {
  kind: Kind | null; label: string | null; labels: Label[];
  onKind: (kind: Kind | null) => void; onLabel: (id: string | null) => void; onEditLabels: () => void;
}) {
  const [open, setOpen] = useState<Panel | null>(null);
  const buttons = useRef<Partial<Record<Panel, HTMLButtonElement | null>>>({});
  const chosen = labels.find((l) => l.id === label);

  const heads: [Panel, boolean, React.ReactNode][] = [
    ["kind", !!kind, kind === "event" ? <><i className="ev" />Events</> : kind === "task" ? <><i className="ring" />To-dos</> : "Events and to-dos"],
    ["label", !!chosen, chosen ? <><i style={{ background: chosen.color }} />{chosen.name}</> : "All labels"],
  ];

  function pick(panel: Panel, choose: () => void) {
    choose();
    setOpen(null);
    // The choice is about to be hidden, so keyboards carry on from the button that opened it.
    buttons.current[panel]?.focus({ preventScroll: true });
  }
  const choice = (panel: Panel, on: boolean, choose: () => void, name: React.ReactNode, key?: string) => (
    <button key={key} aria-pressed={on} onClick={() => pick(panel, choose)}>{name}</button>
  );

  return (
    <div className="filters" role="group" aria-label="Filter">
      <div className="chips">
        {heads.map(([panel, on, name]) => (
          <button key={panel} ref={(b) => { buttons.current[panel] = b; }} className={on ? "on" : undefined}
            aria-expanded={open === panel} aria-controls={`filter-${panel}`} onClick={() => setOpen(open === panel ? null : panel)}>
            {name}<span className="arrow" />
          </button>
        ))}
      </div>
      <div className="fold" id="filter-kind" inert={open !== "kind"}>
        <div>
          <div className="chips">
            {choice("kind", !kind, () => onKind(null), "Both")}
            {choice("kind", kind === "event", () => onKind("event"), <><i className="ev" />Events</>)}
            {choice("kind", kind === "task", () => onKind("task"), <><i className="ring" />To-dos</>)}
          </div>
        </div>
      </div>
      <div className="fold" id="filter-label" inert={open !== "label"}>
        <div>
          <div className="chips">
            {choice("label", !label, () => onLabel(null), "All labels")}
            {labels.map((l) => choice("label", label === l.id, () => onLabel(l.id), <><i style={{ background: l.color }} />{l.name}</>, l.id))}
            <button className="edit" onClick={onEditLabels}>Edit labels</button>
          </div>
        </div>
      </div>
    </div>
  );
}
