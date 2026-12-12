import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SphereLearn Cloud Scraper",
  description: "Cloud crawling and educational dataset extraction for SphereLearn."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}