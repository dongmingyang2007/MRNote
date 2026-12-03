/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/** No resource has arrived for this long: the page's own loading has stopped. */
export const FIRST_SCREEN_QUIET_MS = 700;
/** Callers are let through by now at the latest, however busy the network stays. */
export const FIRST_SCREEN_CAP_MS = 8_000;
/** Once the page is quiet: the idle moment is waited for this long at most. */
export const FIRST_SCREEN_IDLE_TIMEOUT_MS = 1_500;

const FIRST_INPUT_EVENTS = ["pointerdown", "keydown", "contextmenu", "touchstart", "dragstart"] as const;

let isIn = false;
let watching = false;
/** Editors still drawing their first screen (`holdFirstScreen`). */
let holders = 0;
const waiting: (() => void)[] = [];
let stopWatching: (() => void) | null = null;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function idle(run: () => void): () => void {
  const request = (window as unknown as { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof request === "function") {
    const handle = request(run, { timeout: FIRST_SCREEN_IDLE_TIMEOUT_MS });
    return () => (window as unknown as { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback?.(handle);
  }
  // Safari has no requestIdleCallback: a little after the next paint
  const timer = window.setTimeout(run, 200);
  return () => window.clearTimeout(timer);
}

function letThrough(): void {
  if (isIn) return;
  isIn = true;
  stopWatching?.();
  stopWatching = null;
  watching = false;
  for (const run of waiting.splice(0)) {
    try {
      run();
    } catch {
      // one caller's failure is not the others'
    }
  }
}

function watch(): void {
  watching = true;
  const started = now();
  let lastArrival = started;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelIdle: (() => void) | null = null;
  let observer: PerformanceObserver | null = null;
  try {
    if (typeof PerformanceObserver === "function") {
      // counted as they arrive: the resource timing buffer (250 entries) is full long before an editor has loaded
      observer = new PerformanceObserver(() => {
        lastArrival = now();
      });
      observer.observe({ type: "resource", buffered: false });
    }
  } catch {
    observer = null;
  }
  const onInput = () => letThrough();
  for (const type of FIRST_INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
  const tick = () => {
    timer = null;
    const at = now();
    if (at - started >= FIRST_SCREEN_CAP_MS) {
      letThrough();
      return;
    }
    if (holders === 0 && document.readyState === "complete" && at - lastArrival >= FIRST_SCREEN_QUIET_MS) {
      cancelIdle = idle(() => {
        // an editor began to draw while the idle moment was waited for
        if (holders > 0) {
          cancelIdle = null;
          if (timer) clearTimeout(timer);
          timer = setTimeout(tick, 150);
          return;
        }
        letThrough();
      });
      // the cap still holds while the idle moment is waited for
      timer = setTimeout(letThrough, Math.max(0, FIRST_SCREEN_CAP_MS - (at - started)));
      return;
    }
    timer = setTimeout(tick, 150);
  };
  timer = setTimeout(tick, 150);
  stopWatching = () => {
    if (timer) clearTimeout(timer);
    cancelIdle?.();
    observer?.disconnect();
    for (const type of FIRST_INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true });
  };
}

/**
 * Run `run` once the first screen is in (see the module comment). Returns
 * the undo: called before the moment, `run` never runs.
 */
export function afterFirstScreen(run: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (isIn) {
    // the moment has passed: at the next idle moment, never inside the caller's own render
    let cancelled = false;
    const cancel = idle(() => {
      if (!cancelled) run();
    });
    return () => {
      cancelled = true;
      cancel();
    };
  }
  waiting.push(run);
  if (!watching) watch();
  return () => {
    const at = waiting.indexOf(run);
    if (at >= 0) waiting.splice(at, 1);
  };
}











export function holdFirstScreen(): () => void {
  if (typeof window === "undefined" || isIn) return () => undefined;
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
  };
}

/** Whether the first screen is in already. */
export function firstScreenIsIn(): boolean {
  return isIn;
}

/**
 * The reader asked for something that needs the code now (a menu entry
 * chosen, an object to draw): everyone waiting is let through at once.
 */
export function firstScreenIsInNow(): void {
  if (typeof window !== "undefined") letThrough();
}

export function resetAfterFirstScreenForTest(): void {
  stopWatching?.();
  stopWatching = null;
  watching = false;
  isIn = false;
  holders = 0;
  waiting.length = 0;
}
