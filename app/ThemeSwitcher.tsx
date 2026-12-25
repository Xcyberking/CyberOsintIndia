"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";

const THEMES = [
  { key: "royal", name: "Royal Blue", from: "#28caff", to: "#0757e9", deep: "#07152f" },
  { key: "emerald", name: "Emerald", from: "#4ade80", to: "#047857", deep: "#04201a" },
  { key: "violet", name: "Amethyst", from: "#c084fc", to: "#6d28d9", deep: "#130a2e" },
  { key: "amber", name: "Gold", from: "#fbbf24", to: "#b45309", deep: "#1c1305" },
  { key: "rose", name: "Ruby", from: "#fb7185", to: "#be123c", deep: "#22070f" }
] as const;
const STORAGE_KEY = "cx_theme";

export default function ThemeSwitcher() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<string>("royal");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && THEMES.some(t => t.key === saved)) {
        setTheme(saved);
        document.documentElement.setAttribute("data-theme", saved);
        const found = THEMES.find(t => t.key === saved);
        if (found) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", found.deep);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  function choose(key: string) {
    const next = THEMES.find(t => t.key === key);
    if (!next) return;
    setTheme(key);
    document.documentElement.setAttribute("data-theme", key);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next.deep);
    try { localStorage.setItem(STORAGE_KEY, key); } catch {}
  }

  return <div className="cx-theme" ref={box}>
    {open && <div className="cx-theme-pop" role="dialog" aria-label="Choose colour theme">
      <h4>Colour theme</h4>
      <p>Applies to every button, card and the admin console.</p>
      <div className="cx-theme-list">
        {THEMES.map(item => <button type="button" key={item.key} className="cx-theme-opt" aria-pressed={theme === item.key} onClick={() => { choose(item.key); setOpen(false); }}>
          <span className="cx-swatch" style={{ background: "linear-gradient(135deg," + item.from + "," + item.to + ")" }} />
          {item.name}
          {theme === item.key && <Check size={16} />}
        </button>)}
      </div>
    </div>}
    <button type="button" className="cx-theme-fab" aria-label="Change colour theme" title="Change colour theme" aria-expanded={open} onClick={() => setOpen(v => !v)}><Palette size={20} /></button>
  </div>;
}
