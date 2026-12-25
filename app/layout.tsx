import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree";
import "./globals.css";

export const metadata: Metadata = {
  title: "To-do planner",
  description: "A personal calendar and to-do list with labels, due dates and repeats.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "To-do" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#d01c0c" },
    { media: "(prefers-color-scheme: dark)", color: "#5e110a" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
