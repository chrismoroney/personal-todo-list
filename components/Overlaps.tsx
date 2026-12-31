import { friendlyDay, friendlyTime } from "@/lib/dates";
import type { Overlap } from "@/lib/overlaps";

/** Says what an event would clash with. It's only a warning, so saving still works. */
export function Overlaps({ found, today, dated }: { found: Overlap[]; today: string; /** For repeats, which have more than one date. */ dated: boolean }) {
  const [first, ...rest] = found;
  const day = first && friendlyDay(first.day, today);
  const when = day === "Today" || day === "Tomorrow" ? day.toLowerCase() : `on ${day}`;
  return (
    // Always there, so screen readers notice when the text appears.
    <p className="clash" role="status">
      {first && <>Overlaps <b>{first.task.title}</b>{dated && ` ${when}`}, {friendlyTime(first.task.start_time!, first.task.end_time)}{rest.length > 0 && `, and ${rest.length} more`}</>}
    </p>
  );
}
