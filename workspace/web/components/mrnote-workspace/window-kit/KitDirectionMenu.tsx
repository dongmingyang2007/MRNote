"use client";

/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * The window title bar's art-direction switch (CONTRACTS 19.3): one press opens the eight directions, a pick
 * re-themes the window at once (only its theme variables; nothing is generated again).
 */

import { useEffect, useRef, useState } from "react";
import { Palette } from "lucide-react";

import { KIT_DIRS, KIT_DIR_SWATCHES, type KitDir } from "@/lib/vibe-window/kit/direction";

const MENU_STYLE: React.CSSProperties = {
  position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 40, minWidth: 188, padding: 6, borderRadius: 12,
  background: "var(--office-surface, #fff)", boxShadow: "0 12px 32px rgba(0,0,0,.18)", border: "1px solid rgba(0,0,0,.08)",
  display: "flex", flexDirection: "column", gap: 2,
};
const ROW_STYLE: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, padding: "6px 8px", borderRadius: 8, border: 0, background: "transparent",
  font: "inherit", fontSize: 13, color: "inherit", textAlign: "left", cursor: "pointer",
};

export function KitDirectionMenu({ value, onPick, label, names }: {
  value: KitDir | null;
  onPick: (dir: KitDir) => void;
  label: string;
  names: (dir: KitDir) => string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span ref={box} style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" className="wm-titlebar-btn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen((now) => !now)} data-testid="vibe-window-kit-direction"><Palette size={14} aria-hidden /></button>
      {open ? (
        <div role="menu" aria-label={label} style={MENU_STYLE} data-testid="vibe-window-kit-direction-menu">
          {KIT_DIRS.map((dir) => {
            const [a, b, bg] = KIT_DIR_SWATCHES[dir];
            const current = (value ?? "minimal") === dir;
            return (
              <button key={dir} type="button" role="menuitemradio" aria-checked={current} style={{ ...ROW_STYLE, fontWeight: current ? 650 : 450, background: current ? "rgba(0,0,0,.05)" : "transparent" }}
                onClick={() => { onPick(dir); setOpen(false); }} data-testid={`vibe-window-kit-direction-${dir}`}>
                <span aria-hidden style={{ display: "inline-flex", width: 34, height: 18, borderRadius: 6, overflow: "hidden", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.12)", background: bg }}>
                  <span style={{ flex: 1, background: a }} />
                  <span style={{ flex: 1, background: b }} />
                  <span style={{ flex: 1, background: bg }} />
                </span>
                {names(dir)}
              </button>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

export default KitDirectionMenu;
