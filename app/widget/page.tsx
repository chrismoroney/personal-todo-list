import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Metadata } from "next";
import { CopyScript } from "@/components/CopyScript";

export const metadata: Metadata = { title: "iPhone widget" };
// Built once with the site, so the script file isn't needed on the server later.
export const dynamic = "force-static";

export default async function WidgetPage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const file = await readFile(join(process.cwd(), "widget/scriptable.js"), "utf8");
  // Both values are already public: they ship with the planner itself.
  const script = url && key && file
    .replace('"__SUPABASE_URL__"', () => JSON.stringify(url.replace(/\/+$/, "")))
    .replace('"__SUPABASE_KEY__"', () => JSON.stringify(key));

  return (
    <main className="wrap setup">
      <h1>iPhone widget</h1>
      <p>See your day, week or month on your Home Screen. Open this page on your iPhone.</p>
      {script ? (
        <ol>
          <li>Install the free <a href="https://apps.apple.com/app/scriptable/id1405459188">Scriptable</a> app.</li>
          <li>Copy the script. <CopyScript script={script} /></li>
          <li>In Scriptable, tap <b>+</b>, paste, and rename the script <b>To-do</b>.</li>
          <li>Tap the play button. This adds <b>To-do Day</b>, <b>To-do Week</b> and <b>To-do Month</b> to your scripts. Then sign in with your planner email and password.</li>
          <li>Touch and hold your Home Screen and add a <b>Scriptable</b> widget in the size you want. Small shows today. Medium and large can show a day, week or month.</li>
          <li>While the icons are still jiggling, tap the new widget. Under <b>Script</b>, pick <b>To-do Day</b>, <b>To-do Week</b> or <b>To-do Month</b>.</li>
        </ol>
      ) : <p>Connect your database first. The README explains how.</p>}
      {script && <p>To change a widget later, touch and hold it and choose <b>Edit Widget</b>. Already have the script? Copy it again, paste it over your <b>To-do</b> script and tap play once to update every widget. You&apos;ll stay signed in.</p>}
      {script && <p>On medium and large widgets, tap a day, an event or a to-do to open it in your planner. Links open in Safari, so sign in there too.</p>}
      <p><a href="/">Back to your planner</a></p>
    </main>
  );
}
