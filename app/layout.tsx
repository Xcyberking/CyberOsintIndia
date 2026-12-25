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
  themeColor: "#0757e9"
};
const themeBootScript = `(function(){try{var k=localStorage.getItem('cx_theme');if(['royal','emerald','violet','amber','rose'].indexOf(k)>-1){document.documentElement.setAttribute('data-theme',k);}}catch(e){}})();`;
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="royal" suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
    </head>
    <body>
      {children}
      <ThemeSwitcher />
    </body>
  </html>;
}
