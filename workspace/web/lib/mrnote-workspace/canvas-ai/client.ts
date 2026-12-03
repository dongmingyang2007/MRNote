

import { apiGet, apiPost } from "@/lib/api";
import { writeBoardOps } from "@/lib/mrnote-workspace/whiteboard/client";
import type { BoardOp } from "@/lib/mrnote-workspace/whiteboard/model";

export interface CanvasAiRun {
  run_id: string;
  stage: "queued" | "planning" | "placing" | "settling" | "mending" | "done" | "failed";
  created?: number;
  /** The batch's elements, known before they arrive (to bring them in one by one). */
  created_ids?: string[];
  /** What the board's last layout is about to move (told before the move is written: they glide, 18.5d). */
  moving_ids?: string[];
  inverse?: BoardOp[];
  redo?: BoardOp[];
  desk?: Array<{ do: string; page?: string; windows?: unknown; layout?: unknown }>;
  remaining?: unknown[];
  errors?: unknown[];
  say?: string;
  error?: string;
}

export type Viewport = [number, number, number, number];

/** The part of the canvas in view, in the board's world units ([x, y, w, h]), or null when no board is shown. */
export function canvasViewport(doc: Document = document): Viewport | null {
  const board = doc.querySelector<HTMLElement>('[data-testid="whiteboard-layer"]');
  if (!board || board.hidden) return null;
  const rect = board.getBoundingClientRect();
  // the board measures 1000 world units across its own box (WhiteboardLayer MEASURE)
  const scale = rect.width > 0 ? rect.width / 1000 : 1;
  // the canvas's own viewport (WhiteboardEntry's surface), else the window
  const surface = doc.querySelector<HTMLElement>('[data-testid="notebook-canvas-viewport"]');
  const view = surface?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  return [(view.left - rect.left) / scale, (view.top - rect.top) / scale, view.width / scale, view.height / scale];
}

export function startCanvasAi(notebookId: string, input: { prompt: string; image?: string | null; viewport?: Viewport | null }): Promise<{ run_id: string }> {
  return apiPost(`/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}/ai`, {
    prompt: input.prompt,
    ...(input.image ? { image: input.image } : {}),
    ...(input.viewport ? { viewport: input.viewport } : {}),
  });
}

export function canvasAiStatus(notebookId: string, runId: string): Promise<CanvasAiRun> {
  return apiGet(`/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}/ai/runs/${encodeURIComponent(runId)}`);
}

/** The remaining part of a longer plan, run as its own batch (its own step of undo). */
export function applyCanvasPlan(notebookId: string, ops: unknown[], viewport?: Viewport | null): Promise<{ created: string[]; inverse: BoardOp[]; redo: BoardOp[]; remaining: unknown[]; desk: CanvasAiRun["desk"] }> {
  return apiPost(`/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}/ai/apply`, { ops: ops.slice(0, 300), ...(viewport ? { viewport } : {}) });
}

/** Wait for a run to end (done / failed), asking every `everyMs`, at most `maxMs`. */
export async function waitForCanvasAi(notebookId: string, runId: string, onStage?: (run: CanvasAiRun) => void, everyMs = 400, maxMs = 150_000): Promise<CanvasAiRun> {
  const until = Date.now() + maxMs;
  for (;;) {
    const run = await canvasAiStatus(notebookId, runId).catch(() => null);
    if (run) {
      onStage?.(run);
      if (run.stage === "done" || run.stage === "failed") return run;
    }
    if (Date.now() > until) return { run_id: runId, stage: "failed", error: "timeout" };
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

/** Take the batch back: its inverse as one more batch of the board (another person's later change is theirs). */
export function undoCanvasAi(notebookId: string, inverse: BoardOp[]): Promise<unknown> {
  return writeBoardOps(notebookId, inverse, `ai-undo-${crypto.randomUUID()}`);
}
