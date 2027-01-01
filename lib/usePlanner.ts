"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { SaveQueue } from "./queue.ts";
import type { Store } from "./store.ts";

/** Holds the tasks and labels. A change shows at once, then saves in the background. See SaveQueue. */
export function usePlanner(store: Store) {
  const queue = useMemo(() => new SaveQueue(store), [store]);
  const state = useSyncExternalStore(queue.subscribe, queue.getState, queue.getState);
  const { reload, online } = queue;

  useEffect(() => {
    reload();
    // Pick up changes made on another device when this one comes back into view.
    const onShow = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", online);
    };
  }, [reload, online]);

  const unsaved = state.waiting > 0;
  useEffect(() => {
    if (!unsaved) return;
    // The browser asks in its own words whether to leave.
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  // Busy times from work: when the planner opens or comes back into view, and while it stays open.
  // The server skips it if they were just checked.
  const connected = !!state.data?.work;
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

  const { change, retry, discard, clearError } = queue;
  return { ...state, change, reload, retry, discard, clearError };
}
