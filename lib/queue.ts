import type { Data, Store } from "./store.ts";

/** A save that may not have reached the server, or whose reply was lost. Anything else that fails was refused. */
export class Unreachable extends Error {}

/**
 * `show` runs again each time the list is loaded, and `save` each time it's tried, even if an earlier try
 * got through. So doing either twice has to give the same result as doing it once.
 */
type Change = { show: (d: Data) => Data; save: () => Promise<unknown> };

export type PlannerState = {
  /** The saved copy with the waiting changes on top. */
  data: Data | null;
  /** Why the list didn't load. */
  error: string;
  /** How many changes aren't saved yet, including one being saved now. */
  waiting: number;
  /** Set once a save fails, until nothing is waiting. `refused` is the server's reason, or null if it was the connection. */
  problem: { refused: string | null } | null;
  /** The waiting changes are being tried, not held until someone chooses what to do. */
  saving: boolean;
};

/**
 * Shows each change at once and saves them one at a time, in order. When one fails, it and the ones after it
 * stay on screen and wait for retry() or discard(). Loading never overlaps a save, so it can't bring back an
 * older copy.
 */
export class SaveQueue {
  private store: Pick<Store, "load">;
  private base: Data | null = null;
  private waiting: Change[] = [];
  private held = false;
  private problem: PlannerState["problem"] = null;
  private error = "";
  private wantLoad = false;
  private running = false;
  private cameOnline = false;
  private listeners = new Set<() => void>();
  private state: PlannerState = { data: null, error: "", waiting: 0, problem: null, saving: false };

  constructor(store: Pick<Store, "load">) { this.store = store; }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  change = (show: Change["show"], save: Change["save"]) => {
    this.waiting.push({ show, save });
    this.update();
    this.run();
  };

  reload = () => {
    this.wantLoad = true;
    this.run();
  };

  /** Tries the waiting changes again. */
  retry = () => {
    this.held = false;
    this.update();
    this.run();
  };

  /** Tries once more after a connection problem. A refused change stays put, since the answer would be the same. */
  online = () => {
    // A save already on its way may still fail from when the connection was down.
    this.cameOnline = true;
    if (this.held && this.problem?.refused === null) this.retry();
  };

  /** Drops the waiting changes and loads the saved copy. Only while they're held, as one being saved can't be called back. */
  discard = () => {
    if (!this.held) return;
    this.waiting = [];
    this.held = false;
    this.problem = null;
    this.update();
    this.reload();
  };

  clearError = () => {
    this.error = "";
    this.update();
  };

  private update() {
    this.state = {
      data: this.base && this.waiting.reduce((d, c) => c.show(d), this.base),
      error: this.error,
      waiting: this.waiting.length,
      problem: this.problem,
      saving: this.waiting.length > 0 && !this.held,
    };
    this.listeners.forEach((listener) => listener());
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      if (this.waiting.length && !this.held) await this.saveNext();
      else if (this.wantLoad) await this.load();
      else break;
      this.update();
    }
    this.running = false;
  }

  private async saveNext() {
    const next = this.waiting[0];
    this.cameOnline = false;
    try {
      await next.save();
    } catch (e) {
      const refused = e instanceof Unreachable ? null : e instanceof Error && e.message ? e.message : "No reason given.";
      this.problem = { refused };
      this.held = refused !== null || !this.cameOnline;
      return;
    }
    this.base = this.base && next.show(this.base);
    this.waiting.shift();
    if (!this.waiting.length && this.problem) {
      this.problem = null;
      // Other devices may have made changes during the wait.
      this.wantLoad = true;
    }
  }

  private async load() {
    this.wantLoad = false;
    try {
      this.base = await this.store.load();
      this.error = "";
    } catch {
      // While changes are held, the message about those says enough.
      if (!this.problem) this.error = "Couldn't load your tasks. Check your connection and try again.";
    }
  }
}

/** Adds rows to a list, leaving out any that are already in it. */
export const withRows = <T extends { id: string }>(list: T[], ...rows: T[]) =>
  [...list, ...rows.filter((r) => !list.some((x) => x.id === r.id))];

/** Waits for every save, so none is still on its way when they're tried again. A refusal counts over a lost connection. */
export async function saveAll(saves: Promise<unknown>[]) {
  const failed = (await Promise.allSettled(saves)).flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
  if (failed.length) throw failed.find((e) => !(e instanceof Unreachable)) ?? failed[0];
}
