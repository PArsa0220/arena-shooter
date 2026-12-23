import type { MetadataRoute } from "next";

/** Lets Edge or Chrome on Windows install the game as a standalone app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Crate Clash",
    short_name: "Crate Clash",
    description: "3D online arena shooter",
    start_url: "/",
    display: "fullscreen",
    orientation: "landscape",
    background_color: "#101536",
    theme_color: "#101536",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
