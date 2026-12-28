"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Data, Store } from "./store.ts";

/**
 * Holds the tasks and labels. A change shows at once, then saves in the background,
 * one at a time and in order. If a save fails, the saved copy is loaded again.
 */
export function usePlanner(store: Store) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const changes = useRef(0);

  const stale = useRef(false);

  const reload = useCallback(() => {
    queue.current = queue.current.then(async () => {
      const before = changes.current;
      try {
        const fresh = await store.load();
        // A change made while loading is still waiting to save, so this copy lacks it.
        // Skip it; that save asks for a new load when it finishes.
        if (before === changes.current) setData(fresh);
        else stale.current = true;
      } catch {
        setError("Couldn't load your tasks. Check your connection and try again.");
      }
    });
  }, [store]);

  const change = useCallback((show: (d: Data) => Data, save: () => Promise<void>) => {
    changes.current++;
    setData((d) => d && show(d));
    queue.current = queue.current.then(async () => {
      try {
        await save();
        if (stale.current) { stale.current = false; reload(); }
      } catch {
        setError("That change didn't save, so your list was reloaded. Please try it again.");
        reload();
      }
    });
  }, [reload]);

  useEffect(() => {
    reload();
    // Pick up changes made on another device when this one comes back into view.
    const onShow = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [reload]);

  // Busy times from work: when the planner opens or comes back into view, and while it stays open.
  // The server skips it if they were just checked.
  const connected = !!data?.work;
  useEffect(() => {
    if (!connected) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      // If this fails, the next one may not, and the events from last time are still there.
      store.checkWork?.().then((changed) => { if (changed) reload(); }, () => {});
    };
    check();
    const timer = setInterval(check, 16 * 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [store, connected, reload]);

  return { data, error, setError, change, reload };
}
