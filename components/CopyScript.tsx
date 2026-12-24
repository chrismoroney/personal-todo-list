"use client";
import { useState } from "react";

export function CopyScript({ script }: { script: string }) {
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(script.replace('"__SITE_URL__"', () => JSON.stringify(location.origin)));
      setStatus("Copied");
    } catch {
      setStatus("Couldn't copy. Open this page in Safari and try again.");
    }
  }

  return (
    <span className="copy">
      <button className="primary" onClick={copy}>Copy script</button>
      <span role="status">{status}</span>
    </span>
  );
}
