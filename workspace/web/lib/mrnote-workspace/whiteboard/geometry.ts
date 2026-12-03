/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { rectBorderPoint, rectCenter, type CanvasRect } from "@/lib/canvas-connections";
import { inkTouchesArea } from "./ink-erase";

import type { BoardElement, XYWH } from "./model";

export const toRect = ([x, y, w, h]: XYWH): CanvasRect => ({ x, y, width: w, height: h });

export function connectorPath(from: CanvasRect | { x: number; y: number }, to: CanvasRect | { x: number; y: number }, route: string): string {
  const fromRect = "width" in from ? from : null;
  const toRect_ = "width" in to ? to : null;
  const fromCenter = fromRect ? rectCenter(fromRect) : { cx: from.x, cy: from.y };
  const toCenter = toRect_ ? rectCenter(toRect_) : { cx: to.x, cy: to.y };
  const a = fromRect ? rectBorderPoint(fromRect, toCenter.cx, toCenter.cy) : { x: fromCenter.cx, y: fromCenter.cy };
  const b = toRect_ ? rectBorderPoint(toRect_, fromCenter.cx, fromCenter.cy) : { x: toCenter.cx, y: toCenter.cy };
  const r = (n: number) => Math.round(n * 10) / 10;
  if (route === "elbow") {
    const midX = (a.x + b.x) / 2;
    return `M ${r(a.x)} ${r(a.y)} H ${r(midX)} V ${r(b.y)} H ${r(b.x)}`;
  }
  if (route === "curve") {
    const dx = (b.x - a.x) / 2;
    return `M ${r(a.x)} ${r(a.y)} C ${r(a.x + dx)} ${r(a.y)} ${r(b.x - dx)} ${r(b.y)} ${r(b.x)} ${r(b.y)}`;
  }
  return `M ${r(a.x)} ${r(a.y)} L ${r(b.x)} ${r(b.y)}`;
}

export type ConnectorAnchor = "auto" | "n" | "e" | "s" | "w";

export interface ConnectorGeometry {
  /** SVG path data (world units). */
  path: string;
  /** Where its words stand (the middle of the line; an elbow: its middle segment's middle). */
  mid: { x: number; y: number };
  /** An elbow's middle segment: vertical ("x": it can be dragged across) or horizontal ("y"). */
  bendAxis: "x" | "y" | null;
  /** Where it leaves and where it arrives (a pin stands on each). */
  from: { x: number; y: number };
  to: { x: number; y: number };
  




  segments?: { index: number; at: Point; axis: "x" | "y"; value: number }[];
  controls?: { at: Point; value: Point }[];
}

type Point = { x: number; y: number };

function anchorPoint(rect: CanvasRect, anchor: ConnectorAnchor): { x: number; y: number } {
  if (anchor === "n") return { x: rect.x + rect.width / 2, y: rect.y };
  if (anchor === "s") return { x: rect.x + rect.width / 2, y: rect.y + rect.height };
  if (anchor === "w") return { x: rect.x, y: rect.y + rect.height / 2 };
  return { x: rect.x + rect.width, y: rect.y + rect.height / 2 };
}



export type ConnectorPosition = readonly [number, number];

/** The side a border position is on (the nearest edge): the way a line leaves or arrives there. */
export function positionSide(position: ConnectorPosition): ConnectorAnchor {
  const [px, py] = position;
  const sides: [ConnectorAnchor, number][] = [["w", px], ["e", 1 - px], ["n", py], ["s", 1 - py]];
  return sides.reduce((best, each) => (each[1] < best[1] ? each : best))[0];
}

function positionPoint(rect: CanvasRect, position: ConnectorPosition): { x: number; y: number } {
  return { x: rect.x + rect.width * position[0], y: rect.y + rect.height * position[1] };
}

const NORMAL: Record<Exclude<ConnectorAnchor, "auto">, Point> = { n: { x: 0, y: -1 }, e: { x: 1, y: 0 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 } };
/** How far an elbow leaves a thing before it turns (world units). */
const ELBOW_STUB = 20;

/** Points without the ones that change nothing (repeated, or in line with both neighbours: a turn back included). */
function mergeOrthogonal(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - point.x) < 1e-6 && Math.abs(last.y - point.y) < 1e-6) continue;
    const before = out[out.length - 2];
    if (before && last && ((Math.abs(before.x - last.x) < 1e-6 && Math.abs(last.x - point.x) < 1e-6) || (Math.abs(before.y - last.y) < 1e-6 && Math.abs(last.y - point.y) < 1e-6))) out.pop();
    out.push(point);
  }
  return out;
}

/** Whether an axis-aligned segment runs through a box's inside (along its border is not through it). */
function crossesBox(a: Point, b: Point, box: CanvasRect): boolean {
  const e = 0.5;
  const left = box.x + e;
  const right = box.x + box.width - e;
  const top = box.y + e;
  const bottom = box.y + box.height - e;
  if (Math.abs(a.y - b.y) < 1e-6) return a.y > top && a.y < bottom && Math.max(a.x, b.x) > left && Math.min(a.x, b.x) < right;
  if (Math.abs(a.x - b.x) < 1e-6) return a.x > left && a.x < right && Math.max(a.y, b.y) > top && Math.min(a.y, b.y) < bottom;
  return false;
}








function elbowRoute(
  a: Point,
  aSide: ConnectorAnchor,
  aBox: CanvasRect | null,
  b: Point,
  bSide: ConnectorAnchor,
  bBox: CanvasRect | null,
  bend: number,
  offsets?: readonly number[],
): { points: Point[]; mid: Point; bendAxis: "x" | "y" | null; segments: { index: number; at: Point; axis: "x" | "y"; value: number }[] } {
  const na = NORMAL[aSide === "auto" ? "e" : aSide];
  const nb = NORMAL[bSide === "auto" ? "w" : bSide];
  const p1 = aBox ? { x: a.x + na.x * ELBOW_STUB, y: a.y + na.y * ELBOW_STUB } : a;
  const p2 = bBox ? { x: b.x + nb.x * ELBOW_STUB, y: b.y + nb.y * ELBOW_STUB } : b;
  const extent = (box: CanvasRect | null, p: Point) => (box ? { l: box.x, r: box.x + box.width, t: box.y, b: box.y + box.height } : { l: p.x, r: p.x, t: p.y, b: p.y });
  const ea = extent(aBox, a);
  const eb = extent(bBox, b);
  const gap = (lo1: number, hi1: number, lo2: number, hi2: number, fallback: number) => (hi1 <= lo2 ? (hi1 + lo2) / 2 : hi2 <= lo1 ? (hi2 + lo1) / 2 : fallback);
  const xs = new Set([gap(ea.l, ea.r, eb.l, eb.r, (p1.x + p2.x) / 2), (p1.x + p2.x) / 2, p1.x, p2.x, Math.min(ea.l, eb.l) - ELBOW_STUB, Math.max(ea.r, eb.r) + ELBOW_STUB]);
  const ys = new Set([gap(ea.t, ea.b, eb.t, eb.b, (p1.y + p2.y) / 2), (p1.y + p2.y) / 2, p1.y, p2.y, Math.min(ea.t, eb.t) - ELBOW_STUB, Math.max(ea.b, eb.b) + ELBOW_STUB]);
  const ways: Point[][] = [[{ x: p2.x, y: p1.y }], [{ x: p1.x, y: p2.y }]];
  for (const x of xs) ways.push([{ x, y: p1.y }, { x, y: p2.y }]);
  for (const y of ys) ways.push([{ x: p1.x, y }, { x: p2.x, y }]);
  const boxes = [aBox, bBox].filter((box): box is CanvasRect => Boolean(box));
  const same = (p: Point, q: Point) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
  let best: { points: Point[]; score: number } | null = null;
  for (const way of ways) {
    const points = mergeOrthogonal([a, p1, ...way, p2, b]);
    let score = 0;
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1]!;
      const to = points[index]!;
      if (Math.abs(from.x - to.x) > 1e-6 && Math.abs(from.y - to.y) > 1e-6) score += 1e6; // not square
      score += Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
      for (const box of boxes) if (crossesBox(from, to, box)) score += 1e5;
    }
    // a turn costs some length; a turn right at a stub's end a little more (the middle way reads better)
    for (let index = 1; index < points.length - 1; index += 1) score += 20 + (same(points[index]!, p1) || same(points[index]!, p2) ? 5 : 0);
    if (!best || score < best.score - 1e-6) best = { points, score };
  }
  const auto = best!.points.map((point) => ({ ...point }));
  const count = auto.length - 1;
  // the middle segment (the label's, and where an older line's single `bend` goes): the longest between the first and
  // the last
  let pick = -1;
  if (count >= 3) {
    pick = 1;
    for (let index = 2; index < count - 1; index += 1) if (segLength(auto, index) > segLength(auto, pick)) pick = index;
  }
  const values = Array.from({ length: count }, (_, index) => (offsets ? (Number.isFinite(offsets[index]) ? (offsets[index] as number) : 0) : index === pick ? bend : 0));
  const points = shiftSegments(auto, values);
  // a handle on each automatic segment, in the middle of where it is drawn now
  const across = (index: number, value: number): Point => (Math.abs(auto[index]!.y - auto[index + 1]!.y) < 1e-6 ? { x: 0, y: value } : { x: value, y: 0 });
  const moved = (j: number): Point => {
    if (j === 0 || j === count) return auto[j]!;
    const d1 = across(j - 1, values[j - 1]!);
    const d2 = across(j, values[j]!);
    return { x: auto[j]!.x + d1.x + d2.x, y: auto[j]!.y + d1.y + d2.y };
  };
  const segments: { index: number; at: Point; axis: "x" | "y"; value: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const p = auto[index]!;
    const q = auto[index + 1]!;
    if (Math.hypot(p.x - q.x, p.y - q.y) < 1) continue;
    const value = values[index]!;
    const d = across(index, value);
    const from = index === 0 ? { x: stubPoint(p, q).x + d.x, y: stubPoint(p, q).y + d.y } : moved(index);
    const to = index === count - 1 ? { x: stubPoint(q, p).x + d.x, y: stubPoint(q, p).y + d.y } : moved(index + 1);
    segments.push({ index, at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, axis: Math.abs(p.y - q.y) < 1e-6 ? "y" : "x", value });
  }
  const labelSegment = pick >= 0 ? segments.find((segment) => segment.index === pick) : null;
  const mid = labelSegment ? { ...labelSegment.at } : count === 2 ? { ...auto[1]! } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return { points, mid, bendAxis: labelSegment ? labelSegment.axis : null, segments };
}

function segLength(points: readonly Point[], index: number): number {
  return Math.abs(points[index]!.x - points[index + 1]!.x) + Math.abs(points[index]!.y - points[index + 1]!.y);
}

/** Where a first or last segment moved turns off its end: a stub along it (at most half of it). */
function stubPoint(end: Point, toward: Point): Point {
  const length = Math.hypot(toward.x - end.x, toward.y - end.y);
  if (length < 1e-6) return { ...end };
  const by = Math.min(ELBOW_STUB, length / 2);
  return { x: end.x + ((toward.x - end.x) / length) * by, y: end.y + ((toward.y - end.y) / length) * by };
}







export function shiftSegments(auto: readonly Point[], values: readonly number[]): Point[] {
  const count = auto.length - 1;
  const pts = auto.map((point) => ({ ...point }));
  const across = (index: number, value: number): Point => (Math.abs(auto[index]!.y - auto[index + 1]!.y) < 1e-6 ? { x: 0, y: value } : { x: value, y: 0 });
  // the middle ones first (their ends are shared, no point is added)
  for (let index = 1; index < count - 1; index += 1) {
    const value = values[index] ?? 0;
    if (!value) continue;
    const d = across(index, value);
    for (const at of [index, index + 1]) {
      pts[at]!.x += d.x;
      pts[at]!.y += d.y;
    }
  }
  let head: Point[] = [];
  let tail: Point[] = [];
  if (count >= 1 && values[count - 1]) {
    const d = across(count - 1, values[count - 1]!);
    const end = pts[count]!;
    const kink = stubPoint(end, pts[count - 1]!);
    if (count - 1 > 0) {
      pts[count - 1]!.x += d.x;
      pts[count - 1]!.y += d.y;
    }
    tail = [{ x: kink.x + d.x, y: kink.y + d.y }, kink];
  }
  if (count >= 1 && values[0]) {
    const d = across(0, values[0]!);
    const start = pts[0]!;
    const kink = stubPoint(start, auto[1]!);
    head = [kink, { x: kink.x + d.x, y: kink.y + d.y }];
    if (count > 1) {
      pts[1]!.x += d.x;
      pts[1]!.y += d.y;
    }
  }
  const middle = pts.slice(1, count);
  return mergeOrthogonal([pts[0]!, ...head, ...middle, ...tail, pts[count]!]);
}

/** The first two control offsets a line keeps (missing ones: none). */
function controlOffsets(controls: readonly (readonly [number, number])[] | undefined): [Point, Point] {
  const at = (index: number): Point => {
    const pair = controls?.[index];
    return pair && Number.isFinite(pair[0]) && Number.isFinite(pair[1]) ? { x: pair[0], y: pair[1] } : { x: 0, y: 0 };
  };
  return [at(0), at(1)];
}

function orthogonalPath(points: readonly Point[]): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  let path = `M ${r(points[0]!.x)} ${r(points[0]!.y)}`;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    if (Math.abs(from.y - to.y) < 1e-6) path += ` H ${r(to.x)}`;
    else if (Math.abs(from.x - to.x) < 1e-6) path += ` V ${r(to.y)}`;
    else path += ` L ${r(to.x)} ${r(to.y)}`;
  }
  return path;
}

interface LayOptions {
  fromAnchor?: ConnectorAnchor;
  toAnchor?: ConnectorAnchor;
  /** Where on the thing's border an end stands (0..1 across its box); over the anchor when given. */
  fromPosition?: ConnectorPosition;
  toPosition?: ConnectorPosition;
  bend?: number;
  sag?: number;
  /** An elbow's segments moved by hand: each automatic segment's offset across it (world units; over `bend`). */
  offsets?: readonly number[];
  /** A curve's two control points' offsets from their automatic places; a straight line's one turn from its middle. */
  controls?: readonly (readonly [number, number])[];
}








function layConnector(from: CanvasRect | { x: number; y: number }, to: CanvasRect | { x: number; y: number }, route: string, options: LayOptions = {}): ConnectorGeometry {
  const r = (n: number) => Math.round(n * 10) / 10;
  const fromRect = "width" in from ? from : null;
  const toRect_ = "width" in to ? to : null;
  const fc = fromRect ? rectCenter(fromRect) : { cx: from.x, cy: from.y };
  const tc = toRect_ ? rectCenter(toRect_) : { cx: to.x, cy: to.y };
  const horizontal = Math.abs(tc.cx - fc.cx) >= Math.abs(tc.cy - fc.cy);
  /** An end fixed on its thing (a place on the border, or an anchor), or null when it faces the other end. */
  const fixed = (rect: CanvasRect, anchor: ConnectorAnchor | undefined, position: ConnectorPosition | undefined): { point: Point; side: ConnectorAnchor } | null =>
    position ? { point: positionPoint(rect, position), side: positionSide(position) } : anchor && anchor !== "auto" ? { point: anchorPoint(rect, anchor), side: anchor } : null;
  const fromFixed = fromRect ? fixed(fromRect, options.fromAnchor, options.fromPosition) : null;
  const toFixed = toRect_ ? fixed(toRect_, options.toAnchor, options.toPosition) : null;
  const facing = (rect: CanvasRect, toward: { cx: number; cy: number }, pinned: { point: Point; side: ConnectorAnchor } | null): { point: Point; side: ConnectorAnchor } => {
    if (pinned) return pinned;
    const center = rectCenter(rect);
    const side: ConnectorAnchor = horizontal ? (toward.cx >= center.cx ? "e" : "w") : toward.cy >= center.cy ? "s" : "n";
    return { point: anchorPoint(rect, side), side };
  };
  const sag = route === "curve" && options.sag && options.sag > 0 ? options.sag : 0;
  if (sag) {
    // a string between two pins: it leaves each end toward the other and bows `sag` off the straight line
    const a = fromRect ? (fromFixed?.point ?? rectBorderPoint(fromRect, tc.cx, tc.cy)) : { x: fc.cx, y: fc.cy };
    const b = toRect_ ? (toFixed?.point ?? rectBorderPoint(toRect_, fc.cx, fc.cy)) : { x: tc.cx, y: tc.cy };
    // it hangs along the line's normal, the side facing down (a vertical line: to the right), so a string between two
    // pins one above the other still bows; control points a third and two thirds along, out by 4/3 of the droop: the
    // middle stands exactly `sag` from the straight line
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / length;
    let ny = (b.x - a.x) / length;
    if (ny < -1e-6 || (Math.abs(ny) <= 1e-6 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    const out = (sag * 4) / 3;
    const [k1, k2] = controlOffsets(options.controls);
    const c1 = { x: a.x + (b.x - a.x) / 3 + nx * out + k1.x, y: a.y + (b.y - a.y) / 3 + ny * out + k1.y };
    const c2 = { x: a.x + (2 * (b.x - a.x)) / 3 + nx * out + k2.x, y: a.y + (2 * (b.y - a.y)) / 3 + ny * out + k2.y };
    const moved = k1.x || k1.y || k2.x || k2.y;
    return {
      path: `M ${r(a.x)} ${r(a.y)} C ${r(c1.x)} ${r(c1.y)} ${r(c2.x)} ${r(c2.y)} ${r(b.x)} ${r(b.y)}`,
      mid: moved ? { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 } : { x: (a.x + b.x) / 2 + nx * sag, y: (a.y + b.y) / 2 + ny * sag },
      from: { x: a.x, y: a.y },
      to: { x: b.x, y: b.y },
      bendAxis: null,
      controls: [{ at: c1, value: k1 }, { at: c2, value: k2 }],
    };
  }
  if (route === "straight" || (route !== "elbow" && route !== "curve")) {
    const a = fromRect ? (fromFixed?.point ?? rectBorderPoint(fromRect, tc.cx, tc.cy)) : { x: fc.cx, y: fc.cy };
    const b = toRect_ ? (toFixed?.point ?? rectBorderPoint(toRect_, fc.cx, fc.cy)) : { x: tc.cx, y: tc.cy };
    
    const [k] = controlOffsets(options.controls);
    const turn = { x: (a.x + b.x) / 2 + k.x, y: (a.y + b.y) / 2 + k.y };
    const path = k.x || k.y ? `M ${r(a.x)} ${r(a.y)} L ${r(turn.x)} ${r(turn.y)} L ${r(b.x)} ${r(b.y)}` : `M ${r(a.x)} ${r(a.y)} L ${r(b.x)} ${r(b.y)}`;
    return { path, mid: turn, from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y }, bendAxis: null, controls: [{ at: turn, value: k }] };
  }
  // a curve's end fixed on a side that has come to face away from the other end (the thing moved past it) arrives on the
  
  const away = (pinned: { point: Point; side: ConnectorAnchor } | null, toward: { cx: number; cy: number }) => {
    if (route !== "curve" || !pinned || pinned.side === "auto") return pinned;
    const normal = NORMAL[pinned.side];
    return normal.x * (toward.cx - pinned.point.x) + normal.y * (toward.cy - pinned.point.y) < 0 ? null : pinned;
  };
  const start = fromRect ? facing(fromRect, tc, away(fromFixed, tc)) : { point: { x: fc.cx, y: fc.cy }, side: (horizontal ? (tc.cx >= fc.cx ? "e" : "w") : tc.cy >= fc.cy ? "s" : "n") as ConnectorAnchor };
  const end = toRect_ ? facing(toRect_, fc, away(toFixed, fc)) : { point: { x: tc.cx, y: tc.cy }, side: (horizontal ? (fc.cx >= tc.cx ? "e" : "w") : fc.cy >= tc.cy ? "s" : "n") as ConnectorAnchor };
  const a = start.point;
  const b = end.point;
  if (route === "curve") {
    const reach = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 2.4);
    const out = (side: ConnectorAnchor, p: { x: number; y: number }) =>
      side === "e" ? { x: p.x + reach, y: p.y } : side === "w" ? { x: p.x - reach, y: p.y } : side === "s" ? { x: p.x, y: p.y + reach } : { x: p.x, y: p.y - reach };
    const [k1, k2] = controlOffsets(options.controls);
    const c1 = { x: out(start.side, a).x + k1.x, y: out(start.side, a).y + k1.y };
    const c2 = { x: out(end.side, b).x + k2.x, y: out(end.side, b).y + k2.y };
    return {
      path: `M ${r(a.x)} ${r(a.y)} C ${r(c1.x)} ${r(c1.y)} ${r(c2.x)} ${r(c2.y)} ${r(b.x)} ${r(b.y)}`,
      mid: { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 },
      from: { x: a.x, y: a.y },
      to: { x: b.x, y: b.y },
      bendAxis: null,
      controls: [{ at: c1, value: k1 }, { at: c2, value: k2 }],
    };
  }
  // elbow: out along each side's normal, around the two things
  const routed = elbowRoute(a, start.side, fromRect, b, end.side, toRect_, options.bend ?? 0, options.offsets);
  return { path: orthogonalPath(routed.points), mid: routed.mid, from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y }, bendAxis: routed.bendAxis, segments: routed.segments };
}





function inset(end: CanvasRect | { x: number; y: number }, by: number | undefined): CanvasRect | { x: number; y: number } {
  if (!by || !("width" in end)) return end;
  const d = Math.max(0, Math.min(by, end.width / 2 - 1, end.height / 2 - 1));
  return { x: end.x + d, y: end.y + d, width: end.width - 2 * d, height: end.height - 2 * d };
}

export function connectorGeometry(
  from: CanvasRect | { x: number; y: number },
  to: CanvasRect | { x: number; y: number },
  route: string,
  options: LayOptions & { fromInset?: number; toInset?: number } = {},
): ConnectorGeometry {
  return layConnector(inset(from, options.fromInset), inset(to, options.toInset), route, options);
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** Guide lines to draw (world coordinates): vertical at x, horizontal at y. */
  guides: { x?: number; y?: number }[];
}

/**
 * Move `moving` by (dx, dy), then snap its left/centre/right to the nearest such line of
 * `others` within `tolerance` (world units), and the same for top/middle/bottom.
 */
export function snap(moving: CanvasRect, dx: number, dy: number, others: readonly CanvasRect[], tolerance: number): SnapResult {
  const xs = (rect: CanvasRect) => [rect.x, rect.x + rect.width / 2, rect.x + rect.width];
  const ys = (rect: CanvasRect) => [rect.y, rect.y + rect.height / 2, rect.y + rect.height];
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  let bestX: { delta: number; at: number } | null = null;
  let bestY: { delta: number; at: number } | null = null;
  for (const other of others) {
    for (const own of xs(moved)) for (const line of xs(other)) {
      const delta = line - own;
      if (Math.abs(delta) <= tolerance && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, at: line };
    }
    for (const own of ys(moved)) for (const line of ys(other)) {
      const delta = line - own;
      if (Math.abs(delta) <= tolerance && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, at: line };
    }
  }
  const guides: SnapResult["guides"] = [];
  if (bestX) guides.push({ x: bestX.at });
  if (bestY) guides.push({ y: bestY.at });
  return { dx: dx + (bestX?.delta ?? 0), dy: dy + (bestY?.delta ?? 0), guides };
}

export function unionRect(rects: readonly CanvasRect[]): CanvasRect | null {
  if (!rects.length) return null;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A box is taken by a marquee when it lies wholly inside it. */





export function turnedBox(box: CanvasRect, degrees: number | undefined | null): CanvasRect {
  if (!degrees || !Number.isFinite(degrees) || degrees % 180 === 0) return box;
  const turn = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  const width = box.width * cos + box.height * sin;
  const height = box.width * sin + box.height * cos;
  return { x: box.x + box.width / 2 - width / 2, y: box.y + box.height / 2 - height / 2, width, height };
}

export function inMarquee(box: CanvasRect, marquee: CanvasRect): boolean {
  return box.x >= marquee.x && box.y >= marquee.y && box.x + box.width <= marquee.x + marquee.width && box.y + box.height <= marquee.y + marquee.height;
}

/** Boxes that overlap `area` (with a margin): what is worth comparing against while moving. */
export function nearby(rects: readonly CanvasRect[], area: CanvasRect, margin: number): CanvasRect[] {
  return rects.filter(
    (rect) => rect.x < area.x + area.width + margin && rect.x + rect.width > area.x - margin && rect.y < area.y + area.height + margin && rect.y + rect.height > area.y - margin,
  );
}






export function marqueeTakes(element: BoardElement, area: { x: number; y: number; width: number; height: number }): boolean {
  const rotation = typeof element.data.rotation === "number" ? element.data.rotation : 0;
  if (inMarquee(turnedBox(toRect(element.xywh), rotation), area)) return true;
  return element.kind === "ink" && area.width > 0 && area.height > 0 && inkTouchesArea(element, area);
}
