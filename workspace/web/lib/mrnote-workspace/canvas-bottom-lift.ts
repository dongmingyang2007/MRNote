/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { getConsentStatus, onConsentChange } from "@/lib/consent";

/** What the site lays over the bottom of the page (the cookie banner). */
export const BOTTOM_OVERLAYS = "[data-testid='cookie-consent-banner']";
export const CANVAS_BOTTOM_LIFT_VAR = "--canvas-bottom-lift";
/** Air kept between the overlay's top and the chrome's foot. */
const LIFT_GAP_PX = 12;

/**
 * How far the bottom chrome rises (px): above the top of the highest overlay standing in the page's lower half, with
 * a little air; 0 with none. PURE.
 */
export function bottomLift(viewportHeight: number, overlays: ReadonlyArray<{ top: number; bottom: number; width: number; height: number }>): number {
  let lift = 0;
  for (const rect of overlays) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    // a bar or card along the page's foot, not something floating high up
    if (rect.bottom < viewportHeight * 0.5 || rect.top >= viewportHeight) continue;
    lift = Math.max(lift, Math.ceil(viewportHeight - rect.top + LIFT_GAP_PX));
  }
  return lift;
}

/**
 * Keeps `--canvas-bottom-lift` on `root` up to date while the banner can be there; the returned function stops it.
 * Nothing runs once the visitor has chosen (a consent on record: no banner, no lift). Before that the banner is looked
 * for briefly (it comes after the page hydrates), then followed -- its size by a ResizeObserver, its going by its
 * parent's children -- and everything stops, the lift back to 0, when it goes or a choice is recorded. No timer stays.
 */
export function watchCanvasBottomLift(root: HTMLElement = document.documentElement): () => void {
  if (getConsentStatus() !== "unset") return () => undefined;
  // One watch per root, shared by everything that makes way (the canvas's dock, a maximized window's shell): one of
  // them going must not take the lift away from the others while the banner still stands.
  let watch = shared.get(root);
  if (!watch) {
    watch = { users: 0, stop: () => undefined };
    shared.set(root, watch);
    const own = watch;
    own.stop = startWatch(root, () => {
      if (shared.get(root) === own) shared.delete(root);
    });
  }
  const own = watch;
  own.users += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    own.users -= 1;
    if (own.users > 0) return;
    if (shared.get(root) === own) shared.delete(root);
    own.stop();
  };
}

const shared = new Map<HTMLElement, { users: number; stop: () => void }>();

function startWatch(root: HTMLElement, onStopped: () => void): () => void {
  let stopped = false;
  let last = -1;
  let banner: Element | null = null;
  let resize: ResizeObserver | null = null;
  let gone: MutationObserver | null = null;
  let lookFor = 0;
  const set = (lift: number) => {
    if (lift === last) return;
    last = lift;
    if (lift > 0) root.style.setProperty(CANVAS_BOTTOM_LIFT_VAR, `${lift}px`);
    else root.style.removeProperty(CANVAS_BOTTOM_LIFT_VAR);
  };
  const measure = () => {
    if (!banner?.isConnected) return stop();
    set(bottomLift(window.innerHeight, [banner.getBoundingClientRect()]));
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(lookFor);
    resize?.disconnect();
    gone?.disconnect();
    offConsent();
    window.removeEventListener("resize", measure);
    set(0);
    onStopped();
  };
  const follow = (node: Element) => {
    banner = node;
    window.clearInterval(lookFor);
    resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(node);
    if (node.parentElement) {
      gone = new MutationObserver(() => {
        if (!node.isConnected) stop();
      });
      gone.observe(node.parentElement, { childList: true });
    }
    window.addEventListener("resize", measure);
    measure();
  };
  // Accept / Reject record a choice and say so (lib/consent): the banner goes for good
  const offConsent = onConsentChange((status) => {
    if (status !== "unset") stop();
  });
  const now = document.querySelector(BOTTOM_OVERLAYS);
  if (now) follow(now);
  else {
    let tries = 0;
    lookFor = window.setInterval(() => {
      tries += 1;
      const found = document.querySelector(BOTTOM_OVERLAYS);
      if (found) follow(found);
      else if (tries >= 20) stop(); // 10 s: it did not come (a dismissal earlier in this visit)
    }, 500);
  }
  return stop;
}
