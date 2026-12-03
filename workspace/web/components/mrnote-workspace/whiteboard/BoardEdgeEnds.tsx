/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useBoardEdges, type BoardEdgeEnd } from "@/lib/mrnote-workspace/whiteboard/board-edges";

/** The end's drawing in a 12 x 12 box, its tip at (12, 6). */
function endShape(end: BoardEdgeEnd, color: string, paper: string) {
  switch (end) {
    case "arrow":
      return <path d="M1.5 1.5 L11 6 L1.5 10.5" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />;
    case "triangle":
      return <path d="M0.5 0.8 L12 6 L0.5 11.2 Z" fill={color} />;
    case "triangle_hollow":
      return <path d="M1 1.4 L11.2 6 L1 10.6 Z" fill={paper} stroke={color} strokeWidth="1.3" strokeLinejoin="round" />;
    case "dot":
      return <circle cx="7" cy="6" r="4.6" fill={color} />;
    case "circle_hollow":
      return <circle cx="7" cy="6" r="4.2" fill={paper} stroke={color} strokeWidth="1.3" />;
    case "diamond":
      return <path d="M0.5 6 L6.25 0.5 L12 6 L6.25 11.5 Z" fill={color} />;
    case "diamond_hollow":
      return <path d="M1 6 L6.25 1 L11.5 6 L6.25 11 Z" fill={paper} stroke={color} strokeWidth="1.3" strokeLinejoin="round" />;
    case "bar":
      return <path d="M10.5 0.5 V11.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />;
    default:
      return null;
  }
}

/**
 * A push pin standing in the board where the line ends (12 x 16, its point at (6, 15.5)): a round head in the line's
 * colour with its light, a collar, and the steel needle. Upright whatever the line's direction (the evidence board's
 * string is pinned, not pointed).
 */
function pinShape(color: string) {
  return (
    <g>
      <path d="M6 9.2 L6 15.5" stroke="#7d848f" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M3.6 8.2 H8.4 L7.4 10 H4.6 Z" fill={color} stroke="rgb(0 0 0 / 0.35)" strokeWidth="0.5" strokeLinejoin="round" />
      <circle cx="6" cy="5" r="4.6" fill={color} stroke="rgb(0 0 0 / 0.35)" strokeWidth="0.6" />
      <circle cx="4.5" cy="3.5" r="1.5" fill="#ffffff" fillOpacity="0.75" />
    </g>
  );
}

export function EdgeEndMarker({ id, end, color, width, start }: { id: string; end: BoardEdgeEnd; color: string; width: number; start?: boolean }) {
  if (end === "none") return null;
  // a pin is not a marker: it stands over the card it is stuck in (BoardPins)
  if (end === "pin") return null;
  // markerUnits strokeWidth: the end grows with the line; a thin line still gets a clear end
  const size = Math.max(14 / Math.max(width, 0.5), 4.2);
  return (
    <marker id={id} viewBox="0 0 12 12" refX={end === "dot" || end === "circle_hollow" ? 7 : end === "bar" ? 10.5 : 11} refY="6" markerWidth={size} markerHeight={size} orient={start ? "auto-start-reverse" : "auto"} markerUnits="strokeWidth">
      {endShape(end, color, "var(--console-surface, #ffffff)")}
    </marker>
  );
}

/** An end drawn as it stands on a line, for menus (a short line and its end), size px wide. */
export function EndGlyph({ end, size = 44, start = false }: { end: BoardEdgeEnd; size?: number; start?: boolean }) {
  
  // nearly half the glyph's width
  return (
    <svg viewBox="0 -2 30 16" width={size} height={(size * 16) / 30} aria-hidden="true" overflow="visible" style={start ? { transform: "scaleX(-1)" } : undefined}>
      <path d={end === "none" ? "M2 6 H28" : "M2 6 H19"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      {end === "pin" ? (
        // upright, its needle's point on the line's end
        <g transform="translate(14.5 -3.2) scale(0.6)">{pinShape("currentColor")}</g>
      ) : (
        <g transform="translate(17 0)">{endShape(end, "currentColor", "var(--console-surface, #ffffff)")}</g>
      )}
    </svg>
  );
}

/** A pin's width in world units on a line this wide (14 on a thin line, 1.5 more per px past 2). */
export function pinWidth(lineWidth: number): number {
  return 14 + Math.max(0, lineWidth - 2) * 1.5;
}

/**
 * The pins of the board's lines, drawn over the things they are stuck in (the lines run under them): each at its end,
 * upright, its needle's point on the end. In the board's world units.
 */
export function BoardPins({ className }: { className?: string }) {
  const edges = useBoardEdges();
  const pins: { key: string; at: { x: number; y: number }; color: string; width: number }[] = [];
  // a pinned line (the evidence board's string) lies over the cards it is pinned to, from pin head to pin head
  const strings = edges.filter((edge) => edge.startEnd === "pin" || edge.endEnd === "pin");
  for (const edge of edges) {
    const color = edge.color ?? "#1f2328";
    const width = pinWidth(edge.width ?? 2);
    if (edge.startEnd === "pin" && edge.startAt) pins.push({ key: `${edge.id}-start`, at: edge.startAt, color, width });
    if (edge.endEnd === "pin" && edge.endAt) pins.push({ key: `${edge.id}-end`, at: edge.endAt, color, width });
  }
  if (pins.length === 0) return null;
  return (
    <svg className={className} aria-hidden="true" data-testid="whiteboard-pins">
      {strings.map((edge) => {
        const width = edge.width ?? 2;
        return (
          <path
            key={`string-${edge.id}`}
            data-pin-string={edge.id}
            d={edge.path}
            fill="none"
            stroke={edge.color ?? "#1f2328"}
            strokeWidth={width}
            strokeLinecap="round"
            strokeDasharray={edge.dash === "dash" ? `${width * 4} ${width * 3}` : edge.dash === "dot" ? `0.01 ${width * 2.4}` : undefined}
            style={edge.selected ? { filter: "drop-shadow(0 0 2px color-mix(in srgb, var(--console-accent, #0d9488) 80%, transparent))" } : undefined}
          />
        );
      })}
      {pins.map((pin) => {
        const scale = pin.width / 12;
        return (
          <g key={pin.key} data-pin={pin.key} transform={`translate(${pin.at.x - 6 * scale} ${pin.at.y - 15.5 * scale}) scale(${scale})`}>
            {pinShape(pin.color)}
          </g>
        );
      })}
    </svg>
  );
}
