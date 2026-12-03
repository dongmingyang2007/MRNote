

export const VIBE_ENTRANCE_EVENT = "mrai:mrnote-workspace:vibe-entrance";
export const FLY_MS = 300;
export const GROW_MS = 320;

export interface VibeEntrance {
  readonly notebookId: string;
  /** The custom window's page ("" when the opening is of a window type, `windowType`). */
  readonly pageId: string;
  /** The library window itself (the sidebar's 「个性化窗口」): there is one; open, it is flown to and lit. */
  readonly windowType?: "vibe_library";
  /** The window shown, when the opening named it (an own instance). */
  readonly windowId?: string;
  /** It was already open on the canvas before. */
  readonly onCanvas?: boolean;
  /** "before": an opening has started (the window may appear any moment); only keeps the canvas from gliding to it. */
  readonly phase?: "before";
  /** The card it came from, in client pixels. */
  readonly from?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

export function announceVibeEntrance(entrance: VibeEntrance): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<VibeEntrance>(VIBE_ENTRANCE_EVENT, { detail: entrance }));
}

export function cardRect(element: Element | null | undefined): VibeEntrance["from"] {
  const card = element?.closest("[data-testid^='vibe-library-'], li, article") ?? element;
  const rect = card?.getBoundingClientRect();
  return rect && rect.width > 0 ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : undefined;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/**
 * The free place for a window of `size` in the visible world rectangle `view` nearest its left edge (the sidebar):
 * columns from the left, each top to bottom, on a `step` grid; the first that touches no other window. When none
 * is free, the view's top-left corner.
 */
export function freeSpotNearSidebar(view: Box, size: { width: number; height: number }, others: readonly Box[], step = 24, gap = 16): { x: number; y: number } {
  const margin = 24;
  const startX = view.x + margin;
  const startY = view.y + margin;
  const lastX = Math.max(startX, view.x + view.width - size.width - margin);
  const lastY = Math.max(startY, view.y + view.height - size.height - margin);
  for (let x = startX; x <= lastX; x += step) {
    for (let y = startY; y <= lastY; y += step) {
      const place = { x, y, width: size.width, height: size.height };
      if (!others.some((other) => overlaps(place, other, gap))) return { x: Math.round(x), y: Math.round(y) };
    }
  }
  return { x: Math.round(startX), y: Math.round(startY) };
}

// ---- the list in the sidebar opens own windows through the canvas ----------------------------------------------
// The sidebar is outside the canvas, which holds the collaboration instances: it asks, the canvas answers.
export const VIBE_OPEN_OWN_EVENT = "mrai:mrnote-workspace:vibe-open-own";

export interface VibeOpenOwnRequest<Selection, Result> {
  readonly notebookId: string;
  readonly pageId: string;
  readonly selection?: Selection;
  respond(result: Promise<Result>): void;
}

/** Ask the canvas of `notebookId` to open an own window; rejects when no canvas answers within 5 s. */
export function requestOwnVibeOpen<Selection, Result>(notebookId: string, pageId: string, selection?: Selection): Promise<Result> {
  return new Promise<Result>((resolve, reject) => {
    let answered = false;
    const timer = setTimeout(() => {
      if (!answered) reject(new Error("no canvas"));
    }, 5000);
    const detail: VibeOpenOwnRequest<Selection, Result> = {
      notebookId,
      pageId,
      selection,
      respond(result) {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        result.then(resolve, reject);
      },
    };
    window.dispatchEvent(new CustomEvent(VIBE_OPEN_OWN_EVENT, { detail }));
  });
}

export const VIBE_OPEN_SHARE_EVENT = "mrai:mrnote-workspace:vibe-open-share";
