import { createClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/dates";
import { busyBlocks, clockIn, isOutlookLink } from "@/lib/outlook";

const FRESH_MINUTES = 15;
const DAYS_BACK = 7;
const DAYS_AHEAD = 366;
const MAX_BYTES = 5_000_000;

const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Downloads the calendar. Its errors never include the link, which works like a password. */
async function download(link: string) {
  let at = link;
  const signal = AbortSignal.timeout(12_000);
  // Follow redirects by hand, so that they can't lead away from Outlook.
  for (let hops = 0; hops < 4; hops++) {
    if (!isOutlookLink(at)) throw new Error("not Outlook");
    const response = await fetch(at, { signal, redirect: "manual", cache: "no-store" });
    if (response.status >= 300 && response.status < 400) {
      at = new URL(response.headers.get("location") ?? "", at).href;
      continue;
    }
    if (!response.ok || !response.body) throw new Error("no calendar");
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.length) > MAX_BYTES) throw new Error("too big");
      parts.push(part);
    }
    return Buffer.concat(parts).toString("utf8");
  }
  throw new Error("too many redirects");
}

/**
 * Brings in the busy times from the signed-in person's work calendar. With a url, name or all_day it changes
 * those settings too. It uses the caller's own sign-in, so it can only reach what they can.
 */
export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const auth = request.headers.get("authorization");
  if (!url || !key || !auth?.startsWith("Bearer ")) return reply({ error: "Sign in first." }, 401);
  const db = createClient(url, key, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });

  // Fails unless the sign-in is real, so nobody else can make this fetch anything.
  const { data: saved, error } = await db.from("work_calendars").select("url,name,all_day,zone,checked_at").maybeSingle();
  if (error) return reply({ error: "Couldn't open your planner. Sign in again if this keeps happening." }, 401);

  const asked = await request.json().catch(() => null) ?? {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  let zone = text(asked.zone);
  try { clockIn(zone || "?"); } catch { zone = saved?.zone ?? "UTC"; }
  const link = text(asked.url) || saved?.url;
  const name = (text(asked.name) || saved?.name || "Work meeting").slice(0, 200);
  const allDay = typeof asked.all_day === "boolean" ? asked.all_day : saved?.all_day ?? false;
  const changing = "url" in asked || "name" in asked || "all_day" in asked;

  if (!link) return changing ? reply({ error: "Paste your calendar link first." }, 400) : reply({ connected: false });
  if (!isOutlookLink(link)) return reply({ error: "That isn't an Outlook calendar link. It should start with https://outlook and end in .ics." }, 400);
  if (!changing && saved && saved.zone === zone && Date.now() - Date.parse(saved.checked_at) < FRESH_MINUTES * 60_000) return reply({ changed: false });

  const today = clockIn(zone)(new Date()).day;
  const from = addDays(today, -DAYS_BACK), to = addDays(today, DAYS_AHEAD);
  let blocks;
  try {
    blocks = busyBlocks(await download(link), { zone, from, to, allDay });
  } catch {
    const problem = "Outlook didn't send your calendar. The link may have been turned off.";
    if (changing) return reply({ error: `${problem} Check it and try again.` }, 400);
    // Keep what's already in the planner, and say so there.
    await db.from("work_calendars").update({ checked_at: new Date().toISOString(), problem }).not("user_id", "is", null);
    return reply({ changed: true });
  }

  const { error: failed } = await db.rpc("save_work_calendar", {
    link, usual_name: name, with_all_day: allDay, time_zone: zone, blocks, first_day: from, last_day: to,
  });
  return failed ? reply({ error: "Couldn't save your work calendar. Try again in a moment." }, 500) : reply({ changed: true, count: blocks.length });
}
