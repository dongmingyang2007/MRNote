/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { CanvasRect } from "@/lib/canvas-connections";

import { positionSide, type ConnectorAnchor } from "./geometry";

export interface SnapTarget {
  /** One key per thing ("<element id>" or "window:<page id>"). */
  key: string;
  rect: CanvasRect;
  /** The end that joins it, without a side: `{ element }` or `{ window: { page_id } }`. */
  end: Record<string, unknown>;
}

export interface SnapHit {
  /** The connector end as it is stored. */
  end: Record<string, unknown>;
  /** The thing it joins (to outline, with its anchors), or null for a free point. */
  target: SnapTarget | null;
  /** The point it took (world), drawn as the filled dot: an anchor or a border place. */
  point: { x: number; y: number } | null;
}

export const ANCHOR_SNAP_PX = 16;
export const EDGE_SNAP_PX = 12;

const SIDES: readonly Exclude<ConnectorAnchor, "auto">[] = ["n", "e", "s", "w"];

/** A thing's four side anchors (world). */
export function sideAnchors(rect: CanvasRect): { side: Exclude<ConnectorAnchor, "auto">; x: number; y: number }[] {
  return SIDES.map((side) => ({
    side,
    x: side === "e" ? rect.x + rect.width : side === "w" ? rect.x : rect.x + rect.width / 2,
    y: side === "s" ? rect.y + rect.height : side === "n" ? rect.y : rect.y + rect.height / 2,
  }));
}

/** The nearest point on a box's border (from inside as from outside). */
export function nearestBorderPoint(rect: CanvasRect, at: { x: number; y: number }): { x: number; y: number } {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const inside = at.x > rect.x && at.x < right && at.y > rect.y && at.y < bottom;
  if (!inside) return { x: Math.min(Math.max(at.x, rect.x), right), y: Math.min(Math.max(at.y, rect.y), bottom) };
  const choices = [
    { d: at.x - rect.x, p: { x: rect.x, y: at.y } },
    { d: right - at.x, p: { x: right, y: at.y } },
    { d: at.y - rect.y, p: { x: at.x, y: rect.y } },
    { d: bottom - at.y, p: { x: at.x, y: bottom } },
  ];
  return choices.reduce((best, each) => (each.d < best.d ? each : best)).p;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Where an end let go (or held) at `at` (world) goes. `targets` are the things it may join (the line's own other end
 * left out by the caller); `inside` is the thing under the pointer as the page stacks them (a window over the board),
 * or null; `scale` is screen px per world unit.
 */
export function snapConnectorEnd(
  at: { x: number; y: number },
  targets: readonly SnapTarget[],
  scale: number,
  options: {
    inside?: SnapTarget | null;
    anchorPx?: number;
    edgePx?: number;
    

    start?: boolean;
  } = {},
): SnapHit {
  const s = scale > 0 ? scale : 1;
  const anchorReach = (options.anchorPx ?? ANCHOR_SNAP_PX) / s;
  const edgeReach = (options.edgePx ?? EDGE_SNAP_PX) / s;
  const reach = Math.max(anchorReach, edgeReach);
  // a window over the board hides what is under it: only it (and what is beside it) is to be joined there
  const near = targets.filter(
    (target) =>
      at.x >= target.rect.x - reach && at.x <= target.rect.x + target.rect.width + reach && at.y >= target.rect.y - reach && at.y <= target.rect.y + target.rect.height + reach,
  );
  const pool = options.inside && typeof options.inside.end.window === "object" ? near.filter((target) => target.key === options.inside!.key || !contains(options.inside!.rect, at)) : near;
  let anchor: { target: SnapTarget; side: ConnectorAnchor; x: number; y: number; d: number } | null = null;
  for (const target of pool) {
    for (const each of sideAnchors(target.rect)) {
      const d = Math.hypot(each.x - at.x, each.y - at.y);
      if (d <= anchorReach && (!anchor || d < anchor.d)) anchor = { target, side: each.side, x: each.x, y: each.y, d };
    }
  }
  if (anchor) return { end: { ...anchor.target.end, anchor: anchor.side }, target: anchor.target, point: { x: anchor.x, y: anchor.y } };
  let edge: { target: SnapTarget; x: number; y: number; d: number } | null = null;
  for (const target of pool) {
    const p = nearestBorderPoint(target.rect, at);
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d <= edgeReach && (!edge || d < edge.d)) edge = { target, x: p.x, y: p.y, d };
  }
  if (edge) {
    const { rect } = edge.target;
    const position: [number, number] = [
      round4(Math.min(1, Math.max(0, rect.width ? (edge.x - rect.x) / rect.width : 0.5))),
      round4(Math.min(1, Math.max(0, rect.height ? (edge.y - rect.y) / rect.height : 0.5))),
    ];
    // the side is kept as well: a reader that does not know positions still joins the right side
    return { end: { ...edge.target.end, anchor: positionSide(position), position }, target: edge.target, point: { x: edge.x, y: edge.y } };
  }
  if (options.inside && options.start) {
    // (pressed in the middle, no point the nearest: the side is the one the line is dragged toward -- `sideToward`, once
    // it is let go; till then the line leaves from the side facing where it goes)
    if (centralPress(options.inside.rect, at)) return { end: { ...options.inside.end, anchor: "auto" }, target: options.inside, point: null };
    const nearest = sideAnchors(options.inside.rect).reduce((best, each) => (Math.hypot(each.x - at.x, each.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y) ? each : best));
    return { end: { ...options.inside.end, anchor: nearest.side }, target: options.inside, point: { x: nearest.x, y: nearest.y } };
  }
  if (options.inside) return { end: { ...options.inside.end, anchor: "auto" }, target: options.inside, point: null };
  return { end: { point: [Math.round(at.x), Math.round(at.y)] }, target: null, point: null };
}

function contains(rect: CanvasRect, at: { x: number; y: number }): boolean {
  return at.x >= rect.x && at.x <= rect.x + rect.width && at.y >= rect.y && at.y <= rect.y + rect.height;
}

/** A free end held with Shift: the line from `origin` turned to the nearest multiple of 45 degrees, its length kept
 *  along that direction (the projection, so the end stays under the pointer's line). */
export function snapAngle(origin: { x: number; y: number }, at: { x: number; y: number }, stepDegrees = 45): { x: number; y: number } {
  const dx = at.x - origin.x;
  const dy = at.y - origin.y;
  if (!dx && !dy) return at;
  const step = (stepDegrees * Math.PI) / 180;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const length = dx * ux + dy * uy;
  return { x: origin.x + ux * length, y: origin.y + uy * length };
}

/** An end's `position` when it is a valid pair inside the box, else undefined (older data has none). */
export function endPosition(end: Record<string, unknown> | null | undefined): [number, number] | undefined {
  const value = end?.position;
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [x, y] = value;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (x < 0 || x > 1 || y < 0 || y > 1) return undefined;
  return [x, y];
}

 
export const DETACH_PX = 40;

export interface HeldEndHit extends SnapHit {
  /** The side of the thing the end is on now (null for a free point). */
  side: Exclude<ConnectorAnchor, "auto"> | null;
  /** Where along that side (0..1, left to right / top to bottom). */
  along: number | null;
  /** The end was on `stick` and is let go here (a free point). */
  detached: boolean;
}






export function snapHeldEnd(
  at: { x: number; y: number },
  targets: readonly SnapTarget[],
  scale: number,
  options: { inside?: SnapTarget | null; stick?: SnapTarget | null; alt?: boolean } = {},
): HeldEndHit {
  const s = scale > 0 ? scale : 1;
  const stick = options.stick ?? null;
  const others = stick ? targets.filter((target) => target.key !== stick.key) : targets;
  const inside = options.inside && stick && options.inside.key === stick.key ? null : (options.inside ?? null);
  const elsewhere = snapConnectorEnd(at, others, scale, { inside });
  if (elsewhere.target) return { ...elsewhere, ...placeOn(elsewhere.target.rect, elsewhere.point), detached: false };
  if (stick && !options.alt) {
    const border = nearestBorderPoint(stick.rect, at);
    const off = contains(stick.rect, at) ? 0 : Math.hypot(border.x - at.x, border.y - at.y) * s;
    if (off <= DETACH_PX) {
      // on an anchor when it is near one, else the place on the border
      const anchor = sideAnchors(stick.rect).find((each) => Math.hypot(each.x - border.x, each.y - border.y) * s <= ANCHOR_SNAP_PX / 2);
      const point = anchor ? { x: anchor.x, y: anchor.y } : border;
      const { rect } = stick;
      const position: [number, number] = [
        round4(Math.min(1, Math.max(0, rect.width ? (point.x - rect.x) / rect.width : 0.5))),
        round4(Math.min(1, Math.max(0, rect.height ? (point.y - rect.y) / rect.height : 0.5))),
      ];
      const end = anchor ? { ...stick.end, anchor: anchor.side } : { ...stick.end, anchor: positionSide(position), position };
      return { end, target: stick, point, ...placeOn(rect, point), detached: false };
    }
  }
  return { ...elsewhere, side: null, along: null, detached: Boolean(stick) };
}

/** The side a border point is on and where along it. */
function placeOn(rect: CanvasRect, point: { x: number; y: number } | null): { side: Exclude<ConnectorAnchor, "auto"> | null; along: number | null } {
  if (!point) return { side: null, along: null };
  const px = rect.width ? (point.x - rect.x) / rect.width : 0.5;
  const py = rect.height ? (point.y - rect.y) / rect.height : 0.5;
  const side = positionSide([Math.min(1, Math.max(0, px)), Math.min(1, Math.max(0, py))]) as Exclude<ConnectorAnchor, "auto">;
  return { side, along: round4(Math.min(1, Math.max(0, side === "n" || side === "s" ? px : py))) };
}

/**
 * Whether a press inside a box has no one nearest connection point: its two nearest are about as near (within a tenth
 * of the box's smaller side, at least 4 units) -- the middle of a square, the middle line of a long box.
 */
export function centralPress(rect: CanvasRect, at: { x: number; y: number }): boolean {
  const near = sideAnchors(rect)
    .map((each) => Math.hypot(each.x - at.x, each.y - at.y))
    .sort((a, b) => a - b);
  return (near[1] ?? Infinity) - (near[0] ?? 0) < Math.max(4, Math.min(rect.width, rect.height) / 10);
}

/** The side of a box a line dragged toward `toward` leaves from: the one facing it, the box's proportions counted. */
export function sideToward(rect: CanvasRect, toward: { x: number; y: number }): Exclude<ConnectorAnchor, "auto"> {
  const dx = (toward.x - (rect.x + rect.width / 2)) / Math.max(1, rect.width / 2);
  const dy = (toward.y - (rect.y + rect.height / 2)) / Math.max(1, rect.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "e" : "w";
  return dy >= 0 ? "s" : "n";
}
