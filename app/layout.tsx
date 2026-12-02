import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./theme.css";
import ThemeSwitcher from "./ThemeSwitcher";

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
  themeColor: "#07152f"
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const themeBoot = 'try{var t=localStorage.getItem("cx_theme");if(["royal","emerald","violet","amber","rose"].indexOf(t)>-1)document.documentElement.setAttribute("data-theme",t)}catch(e){}';
  return <html lang="en" data-theme="royal" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeBoot }} /></head>
    <body>{children}<ThemeSwitcher /></body>
  </html>;
}