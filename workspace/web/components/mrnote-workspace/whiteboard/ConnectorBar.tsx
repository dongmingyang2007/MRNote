"use client";









/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations } from "next-intl";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BoardEdgeEnd } from "@/lib/mrnote-workspace/whiteboard/board-edges";
import { CONNECTOR_WIDTH_MAX, CONNECTOR_WIDTH_MIN } from "@/lib/mrnote-workspace/whiteboard/events";

import { EdgeEndMarker, EndGlyph } from "./BoardEdgeEnds";
import styles from "./whiteboard.module.css";

export interface ConnectorLook {
  route: "straight" | "elbow" | "curve";
  start: BoardEdgeEnd;
  end: BoardEdgeEnd;
  width: number;
  dash: "solid" | "dash" | "dot";
  color: string;
  /** A curve's droop (0: none); the string preset hangs 36. */
  sag: number;
}

/** The evidence board's string (CONTRACTS §18.5): a drooping curve, no arrows, a push pin at each end. */
export const STRING_PRESET = { route: "curve", sag: 36, start: "pin", end: "pin", dash: "solid", width: 2 } as const;

export const CONNECTOR_ENDS: readonly BoardEdgeEnd[] = ["none", "arrow", "triangle", "triangle_hollow", "dot", "circle_hollow", "diamond", "diamond_hollow", "bar", "pin"];
/** Lines dark enough on the canvas's paper (the default first), then the canvas's colours. */
export const CONNECTOR_COLORS = ["#1f2328", "#5b6472", "#3b5bdb", "#0b7a6b", "#c2410c", "#be123c", "#7c3aed", "#a16207"] as const;
const WIDTHS = [1, 2, 4, 6] as const;

export function RouteGlyph({ route, size = 28 }: { route: ConnectorLook["route"]; size?: number }) {
  const d = route === "straight" ? "M5 23 L23 5" : route === "elbow" ? "M4 22 H14 V6 H23" : "M4 22 C14 22 14 6 23 6";
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d={route === "straight" ? "M15.5 5 H23 V12.5" : "M17.5 2.5 L23.5 6 L17.5 9.5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A width as people read it: 2 px, 1.5 px. */
function widthText(width: number): string {
  return `${Number.isInteger(width) ? width : width.toFixed(1)} px`;
}






export function WidthSlider({ value, onChange, live = false, label, testId }: {
  value: number;
  onChange: (width: number) => void;
  live?: boolean;
  label: string;
  testId: string;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const settle = () => {
    if (draft !== null && !live && draft !== value) onChange(draft);
    setDraft(null);
  };
  return (
    <span className={styles.widthSlider}>
      <input
        type="range"
        min={CONNECTOR_WIDTH_MIN}
        max={CONNECTOR_WIDTH_MAX}
        step={0.5}
        value={shown}
        aria-label={label}
        aria-valuetext={widthText(shown)}
        data-testid={testId}
        style={{ ["--fill" as string]: `${((shown - CONNECTOR_WIDTH_MIN) / (CONNECTOR_WIDTH_MAX - CONNECTOR_WIDTH_MIN)) * 100}%` }}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          setDraft(next);
          if (live) onChange(next);
        }}
        onPointerUp={settle}
        onKeyUp={settle}
        onBlur={settle}
        // the arrows move the slider, not the menu's highlight
        onKeyDown={(event: ReactKeyboardEvent) => event.stopPropagation()}
      />
      <output className={styles.widthValue}>{widthText(shown)}</output>
    </span>
  );
}

/** The line as it will be drawn: its route, its ends, its dash, its width and its colour, at a glance. */
function ConnectorPreview({ look }: { look: ConnectorLook }) {
  const id = `connector-preview-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const width = Math.max(CONNECTOR_WIDTH_MIN, look.width);
  const d = look.route === "straight"
    ? "M28 44 L232 16"
    : look.route === "elbow"
      ? "M28 44 H130 V16 H232"
      : look.sag > 0
        ? "M28 18 C96 58 164 58 232 18"
        : "M28 44 C130 44 130 16 232 16";
  const dash = look.dash === "dash" ? `${width * 3 + 3} ${width * 2 + 4}` : look.dash === "dot" ? `0.1 ${width * 2 + 4}` : undefined;
  const ends = look.sag > 0 ? [[28, 18], [232, 18]] : look.route === "straight" ? [[28, 44], [232, 16]] : [[28, 44], [232, 16]];
  return (
    <svg className={styles.connectorPreview} viewBox="0 0 260 60" aria-hidden="true" data-testid="connector-preview">
      <defs>
        <EdgeEndMarker id={`${id}-s`} end={look.start} color={look.color} width={width} start />
        <EdgeEndMarker id={`${id}-e`} end={look.end} color={look.color} width={width} />
      </defs>
      <path
        d={d}
        fill="none"
        stroke={look.color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dash}
        markerStart={look.start !== "none" && look.start !== "pin" ? `url(#${id}-s)` : undefined}
        markerEnd={look.end !== "none" && look.end !== "pin" ? `url(#${id}-e)` : undefined}
      />
      {/* a push pin end (drawn over cards on the board): a head at the line's end */}
      {look.start === "pin" ? <circle cx={ends[0]![0]} cy={ends[0]![1]} r={5} fill={look.color} /> : null}
      {look.end === "pin" ? <circle cx={ends[1]![0]} cy={ends[1]![1]} r={5} fill={look.color} /> : null}
    </svg>
  );
}

export function ConnectorBar({
  look,
  onChange,
  onLabel,
  routes = true,
  testIdPrefix = "whiteboard-connector",
  menuSide = "top",
  layout = "bar",
}: {
  look: ConnectorLook;
  onChange: (next: Partial<ConnectorLook>) => void;
  /** Words on the line (a selected line's bar; the dock's default look has none). */
  onLabel?: () => void;
  /** The line types and the string preset (the dock's panel has them in its own first row). */
  routes?: boolean;
  testIdPrefix?: string;
  menuSide?: "top" | "right" | "bottom" | "left";
  /** "panel": the dock's default look, in three titled groups (ends, line, colour), drawn large. */
  layout?: "bar" | "panel";
}) {
  const t = useTranslations("console-notebooks");
  const k = (key: string) => t(`mrnoteWorkspace.whiteboard.${key}`);
  const endMenu = (side: "start" | "end", glyph = 40) => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={styles.connectorEndButton} data-size={glyph > 40 ? "large" : undefined} aria-label={k(side === "start" ? "connectorStart" : "connectorEnd")} title={k(side === "start" ? "connectorStart" : "connectorEnd")} data-testid={`${testIdPrefix}-${side}`}>
          <EndGlyph end={look[side]} size={glyph} start={side === "start"} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={menuSide} sideOffset={10} className={styles.connectorMenu}>
        <div className={styles.connectorEndGrid}>
          {CONNECTOR_ENDS.map((end) => (
            <DropdownMenuItem
              key={end}
              className={styles.connectorEndCell}
              data-current={look[side] === end ? "" : undefined}
              title={k(`end_${end}`)}
              aria-label={k(`end_${end}`)}
              onSelect={() => onChange({ [side]: end })}
              data-testid={`${testIdPrefix}-${side}-${end}`}
            >
              <EndGlyph end={end} size={52} start={side === "start"} />
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const swatches = (
    <span className={styles.swatches} role="group" aria-label={k("color")}>
      {CONNECTOR_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          className={styles.swatch}
          data-size={layout === "panel" ? "large" : undefined}
          style={{ background: color }}
          aria-label={`${k("color")} ${color}`}
          aria-pressed={look.color === color}
          title={k("color")}
          onClick={() => onChange({ color })}
        />
      ))}
      {/* any colour (the swatches are the canvas's palette) */}
      <label className={styles.customColor} data-size={layout === "panel" ? "large" : undefined} title={k("customColor")} data-current={CONNECTOR_COLORS.includes(look.color as (typeof CONNECTOR_COLORS)[number]) ? undefined : ""}>
        <input type="color" value={look.color} aria-label={k("customColor")} data-testid={`${testIdPrefix}-custom-color`} onChange={(event) => onChange({ color: event.currentTarget.value })} />
      </label>
    </span>
  );
  if (layout === "panel")
    
    // its ends (start, swap, end, each named), its dash, its width on a slider, its colour
    return (
      <div className={styles.connectorPanelGroups} data-testid={`${testIdPrefix}-bar`}>
        <ConnectorPreview look={look} />
        <div className={styles.connectorFields}>
          <span className={styles.connectorFieldLabel}>{k("ends")}</span>
          <span className={styles.connectorFieldControls}>
            <span className={styles.connectorEndField}>
              {endMenu("start", 48)}
              <span className={styles.connectorEndCaption}>{k("connectorStart")}</span>
            </span>
            <button type="button" className={styles.connectorSwap} aria-label={k("swapEnds")} title={k("swapEnds")} onClick={() => onChange({ start: look.end, end: look.start })} data-testid={`${testIdPrefix}-swap`}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 8h15l-3-3M20 16H5l3 3" />
              </svg>
            </button>
            <span className={styles.connectorEndField}>
              {endMenu("end", 48)}
              <span className={styles.connectorEndCaption}>{k("connectorEnd")}</span>
            </span>
          </span>

          <span className={styles.connectorFieldLabel}>{k("dashKind")}</span>
          <span className={styles.connectorSegment} role="radiogroup" aria-label={k("dashKind")}>
            {(["solid", "dash", "dot"] as const).map((dash) => (
              <button key={dash} type="button" role="radio" className={styles.connectorSegmentButton} aria-checked={look.dash === dash} title={k(`dash_${dash}`)} aria-label={k(`dash_${dash}`)} onClick={() => onChange({ dash })} data-testid={`${testIdPrefix}-dash-${dash}`}>
                <svg viewBox="0 0 44 12" width="44" height="12" aria-hidden="true">
                  <path d="M3 6 H41" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={dash === "dash" ? "7 5" : dash === "dot" ? "0.1 5.5" : undefined} />
                </svg>
              </button>
            ))}
          </span>

          <span className={styles.connectorFieldLabel}>{k("lineWidth")}</span>
          <WidthSlider value={look.width} live label={k("lineWidth")} testId={`${testIdPrefix}-width`} onChange={(width) => onChange({ width })} />

          <span className={styles.connectorFieldLabel}>{k("color")}</span>
          {swatches}
        </div>
      </div>
    );
  return (
    <span className={styles.connectorBar} role="group" aria-label={k("tool.connector")} data-testid={`${testIdPrefix}-bar`}>
      {routes ? (
        <>
      {(["straight", "elbow", "curve"] as const).map((route) => (
        <button
          key={route}
          type="button"
          className={styles.command}
          aria-pressed={look.route === route && !look.sag}
          aria-label={k(`route_${route}`)}
          title={k(`route_${route}`)}
          onClick={() => onChange({ route })}
          data-testid={`${testIdPrefix}-route-${route}`}
        >
          <RouteGlyph route={route} size={22} />
        </button>
      ))}
      <button
        type="button"
        className={styles.command}
        aria-pressed={look.sag > 0}
        aria-label={k("preset_string")}
        title={k("preset_string")}
        onClick={() => onChange({ ...STRING_PRESET, color: look.color === CONNECTOR_COLORS[0] ? "#be123c" : look.color })}
        data-testid={`${testIdPrefix}-preset-string`}
      >
        <svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">
          <path d="M5 9 C10 19 18 19 23 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="5" cy="9" r="3" fill="currentColor" />
          <circle cx="23" cy="9" r="3" fill="currentColor" />
        </svg>
      </button>
      <span className={styles.separator} aria-hidden="true" />
        </>
      ) : null}
      {endMenu("start")}
      <button type="button" className={styles.command} aria-label={k("swapEnds")} title={k("swapEnds")} onClick={() => onChange({ start: look.end, end: look.start })} data-testid={`${testIdPrefix}-swap`}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8h15l-3-3M20 16H5l3 3" />
        </svg>
      </button>
      {endMenu("end")}
      <span className={styles.separator} aria-hidden="true" />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" className={styles.command} aria-label={k("lineStyle")} title={k("lineStyle")} data-testid={`${testIdPrefix}-line`}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M3 12 H21" stroke="currentColor" strokeWidth={Math.min(look.width, 5)} strokeLinecap="round" strokeDasharray={look.dash === "dash" ? "5 4" : look.dash === "dot" ? "0.1 4" : undefined} />
            </svg>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={menuSide} sideOffset={10} className={styles.connectorMenu}>
          <div className={styles.connectorLineGrid}>
            {(["solid", "dash", "dot"] as const).map((dash) => (
              <DropdownMenuItem key={dash} className={styles.connectorLineCell} data-current={look.dash === dash ? "" : undefined} title={k(`dash_${dash}`)} aria-label={k(`dash_${dash}`)} onSelect={() => onChange({ dash })} data-testid={`${testIdPrefix}-dash-${dash}`}>
                <svg viewBox="0 0 60 12" width="60" height="12" aria-hidden="true">
                  <path d="M4 6 H56" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={dash === "dash" ? "8 6" : dash === "dot" ? "0.1 6" : undefined} />
                </svg>
              </DropdownMenuItem>
            ))}
            {WIDTHS.map((width) => (
              <DropdownMenuItem key={width} className={styles.connectorLineCell} data-current={look.width === width ? "" : undefined} title={`${width} px`} aria-label={`${width} px`} onSelect={() => onChange({ width })} data-testid={`${testIdPrefix}-width-${width}`}>
                <svg viewBox="0 0 60 12" width="60" height="12" aria-hidden="true">
                  <path d="M4 6 H56" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
                </svg>
              </DropdownMenuItem>
            ))}
          </div>
          { }
          <div className={styles.connectorMenuSlider}>
            <WidthSlider value={look.width} label={k("lineWidth")} testId={`${testIdPrefix}-width-slider`} onChange={(width) => onChange({ width })} />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className={styles.swatches} role="group" aria-label={k("color")}>
        {CONNECTOR_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className={styles.swatch}
            style={{ background: color }}
            aria-label={`${k("color")} ${color}`}
            aria-pressed={look.color === color}
            title={k("color")}
            onClick={() => onChange({ color })}
          />
        ))}
        {/* any colour (the swatches are the canvas's palette) */}
        <label className={styles.customColor} title={k("customColor")} data-current={CONNECTOR_COLORS.includes(look.color as (typeof CONNECTOR_COLORS)[number]) ? undefined : ""}>
          <input
            type="color"
            value={look.color}
            aria-label={k("customColor")}
            data-testid={`${testIdPrefix}-custom-color`}
            onChange={(event) => onChange({ color: event.currentTarget.value })}
          />
        </label>
      </span>
      {onLabel ? (
        <>
      <span className={styles.separator} aria-hidden="true" />
      <button type="button" className={styles.command} aria-label={k("connectorLabel")} title={k("connectorLabel")} onClick={onLabel} data-testid={`${testIdPrefix}-label-button`}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 7V5h14v2M12 5v14M9 19h6" />
        </svg>
      </button>
        </>
      ) : null}
    </span>
  );
}
