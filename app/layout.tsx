import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree";
import "./globals.css";

export const metadata: Metadata = {
  title: "To-do planner",
  description: "A personal to-do planner with labels, due dates and repeating tasks.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "To-do" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffd23f" },
    { media: "(prefers-color-scheme: dark)", color: "#4a3a06" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
