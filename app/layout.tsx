import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./theme.css";

export const metadata: Metadata = {
  title: "CyberX OSINT | Open-source intelligence workspace",
  description: "A privacy-conscious workspace for public domain and network research.",
  applicationName: "CyberX OSINT",
  manifest: "/manifest.webmanifest"
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0757e9"
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="royal" suppressHydrationWarning>
    <body>{children}</body>
  </html>;
}
