import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "To-do planner",
    short_name: "To-do",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#d01c0c",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
