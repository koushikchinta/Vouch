import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Vouch — Interviewer agents",
  description:
    "Build thoughtful interviews. Find the person behind the resume.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
