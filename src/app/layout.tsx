import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/lilita-one";
import "@fontsource-variable/nunito";
import "./globals.css";

export const metadata: Metadata = {
  title: "Crate Clash · 3D Online Arena Shooter",
  description: "A colorful 2-16 player arena shooter with matchmaking, private rooms, bots and leaderboards.",
};

export const viewport: Viewport = { themeColor: "#101536" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
