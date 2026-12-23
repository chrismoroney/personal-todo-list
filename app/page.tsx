"use client";
import type { Session } from "@supabase/supabase-js";
import { useEffect, useMemo, useState } from "react";
import { Planner } from "@/components/Planner";
import { SignIn } from "@/components/SignIn";
import { cloudStore, demoStore, supabase } from "@/lib/store";

export default function Page() {
  // undefined: still checking. null: signed out.
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return setSession(null);
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const user = session?.user.id;
  // One store per user, so signing in as someone else starts clean.
  const store = useMemo(() => (supabase ? user && cloudStore(supabase) : demoStore()), [user]);

  if (session === undefined) return <p className="loading">Opening your planner…</p>;
  if (!store) return <SignIn />;
  return <Planner key={user ?? "demo"} store={store} email={session?.user.email} demo={!supabase} />;
}
