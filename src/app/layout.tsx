import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-display", axes: ["opsz"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "CounterLab: turn a claim into an experiment",
  description:
    "Paste an educational YouTube video. CounterLab retrieves it through Monid, pins down the claim and its assumptions, and OpenUI generates an interactive experiment where you change an assumption and see the computed result.",
};

export const viewport: Viewport = { themeColor: "#f6f2ea" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${fraunces.variable} ${mono.variable}`}>{children}</body>
    </html>
  );
}
