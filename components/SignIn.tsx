"use client";
import { useState } from "react";
import { supabase } from "@/lib/store";

export function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase!.auth.signInWithPassword({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (error) setError(error.message);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <main className="signin">
      <form onSubmit={submit}>
        <h1>To-do planner</h1>
        <label>Email<input id="email" name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input id="password" name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="bad">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}
