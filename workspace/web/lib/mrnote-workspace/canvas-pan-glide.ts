/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/** Below this (px/ms) a release does not glide. */
export const PAN_GLIDE_MIN_SPEED = 0.05;
/** At most this (px/ms): a fast trackpad flick. */
export const PAN_GLIDE_MAX_SPEED = 3;
/** How fast a glide slows: its speed falls to 1/e every this many ms (a trackpad's feel); it goes speed x this in all. */
export const PAN_GLIDE_DECAY_MS = 325;


export const PAN_GLIDE_MAX_TRAVEL = 600;
/** The speed is read over at least this long (one frame): two samples a moment apart said nothing of a speed. */
const MIN_SPAN_MS = 16;

export interface PanSample {
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

/** The glide's starting speed (px/ms) from the drag's samples, or null when it should not glide. `dragged`: how far the
 *  drag went (px), which the glide never goes beyond. */
export function panGlideVelocity(samples: readonly PanSample[], releasedAt: number, dragged = Number.POSITIVE_INFINITY): { vx: number; vy: number } | null {
  const recent = samples.filter((sample) => releasedAt - sample.t <= 100);
  if (recent.length < 2) return null;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  // (a millisecond between two samples far apart -- coalesced events, a pointer that jumped -- read as hundreds of px a
  
  const span = Math.max(MIN_SPAN_MS, last.t - first.t);
  let vx = (last.x - first.x) / span;
  let vy = (last.y - first.y) / span;
  const speed = Math.hypot(vx, vy);
  if (speed < PAN_GLIDE_MIN_SPEED || releasedAt - last.t > 60) return null;
  const most = Math.min(PAN_GLIDE_MAX_SPEED, Math.min(PAN_GLIDE_MAX_TRAVEL, Math.max(0, dragged)) / PAN_GLIDE_DECAY_MS);
  if (most < PAN_GLIDE_MIN_SPEED) return null;
  if (speed > most) {
    vx = (vx / speed) * most;
    vy = (vy / speed) * most;
  }
  return { vx, vy };
}
