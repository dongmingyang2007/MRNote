"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import {
  applyCanvasPlan,
  canvasViewport,
  startCanvasAi,
  undoCanvasAi,
  waitForCanvasAi,
  type CanvasAiRun,
} from "@/lib/mrnote-workspace/canvas-ai/client";
import { openAppPageHref } from "@/lib/answer-citation-links";
import { animateIncoming, animateMoves, registerExternalUndo } from "@/lib/mrnote-workspace/whiteboard/external";
import { fitCanvasToBoard } from "@/lib/mrnote-workspace/workspace/events";
import { localizedAppHref } from "@/lib/chat-memory";
import type { BoardOp } from "@/lib/mrnote-workspace/whiteboard/model";

import "./canvasAi.css";

const MAX_PICTURE_BYTES = 6 * 1024 * 1024;

function readPicture(file: File): Promise<string | null> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > MAX_PICTURE_BYTES) return Promise.resolve(null);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

/** The desk's part of a run: pages opened as windows here (the person's own desk). */
/** Where the hint goes: the middle of the canvas's own viewport (the board is drawn round it), else the window's. */
function readingSpot(doc: Document): { x: number; y: number } {
  const surface = doc.querySelector<HTMLElement>('[data-testid="notebook-canvas-viewport"]');
  const box = surface?.getBoundingClientRect();
  if (box && box.width > 0) return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  return { x: (doc.defaultView?.innerWidth ?? 0) / 2, y: (doc.defaultView?.innerHeight ?? 0) / 2 };
}

function runDesk(notebookId: string, desk: CanvasAiRun["desk"]): void {
  for (const step of desk ?? []) {
    if (step.do === "open_window" && typeof step.page === "string") {
      const href = localizedAppHref(`/app/notebooks/${encodeURIComponent(notebookId)}?openPage=${encodeURIComponent(step.page)}`);
      openAppPageHref(href);
    }
  }
}

export function CanvasAiBar({ notebookId, onClose }: { notebookId: string; onClose?: () => void }) {
  const t = useTranslations("console-notebooks");
  const [prompt, setPrompt] = useState("");
  const [picture, setPicture] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<{ created: number; inverse: BoardOp[]; remaining: unknown[] } | null>(null);
  const [offerFit, setOfferFit] = useState(false);
  // a light hint on the board while the model reads the picture (before its first things are up): not an element
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const watching = useRef<(() => void) | null>(null);
  useEffect(() => field.current?.focus(), []);

  const take = useCallback(async (files: FileList | File[] | null | undefined) => {
    const file = Array.from(files ?? []).find((item) => item.type.startsWith("image/"));
    if (!file) return false;
    const data = await readPicture(file);
    if (data) setPicture(data);
    return Boolean(data);
  }, []);

  const go = useCallback(async () => {
    const said = prompt.trim();
    if (!said || working) return;
    setWorking(true);
    setFailed(null);
    setResult(null);
    setOfferFit(false);
    try {
      setReading(Boolean(picture));
      const viewAtStart = canvasViewport();
      // did the person pan or zoom while the board was made? told by their own input, not by measuring the view

      let moved = false;
      const bar = rootRef.current;
      const mark = (event: Event) => {
        if (bar && event.target instanceof Node && bar.contains(event.target)) return;
        if (event instanceof KeyboardEvent && !((event.ctrlKey || event.metaKey) && /^[=+\-0]$/.test(event.key)) && !/^Arrow|^Page|^Home$|^End$/.test(event.key)) return;
        moved = true;
      };
      const kinds = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
      kinds.forEach((kind) => window.addEventListener(kind, mark, { capture: true, passive: true }));
      watching.current = () => kinds.forEach((kind) => window.removeEventListener(kind, mark, { capture: true }));
      const { run_id } = await startCanvasAi(notebookId, { prompt: said, image: picture, viewport: viewAtStart });
      const animated = new Set<string>();
      const bringIn = (ids: readonly string[] | undefined) => {
        // the board itself is the first id; anything after it is the plan's own: the hint has done its work
        if ((ids?.length ?? 0) > 1) setReading(false);
        const fresh = (ids ?? []).filter((id) => !animated.has(id));
        fresh.forEach((id) => animated.add(id));
        // the batch's elements come in one by one as the room brings them (18.5b)
        if (fresh.length) animateIncoming(fresh, { stagger: Math.max(20, Math.min(60, 3000 / fresh.length)) });
      };
      let glided = false;
      const run = await waitForCanvasAi(notebookId, run_id, (now) => {
        bringIn(now.created_ids);
        // the board laid out cluster by cluster at its end: what is already up glides to its place (18.5d)
        if (!glided && now.moving_ids?.length) {
          glided = true;
          animateMoves(now.moving_ids, { ms: 700 });
        }
      });
      if (run.stage !== "done") {
        setFailed(run.error || "failed");
        return;
      }
      bringIn(run.created_ids);
      runDesk(notebookId, run.desk);
      // the whole batch is one step of this canvas's own undo (⌘Z), as a hand-made change is
      if (run.inverse?.length) registerExternalUndo(notebookId, { label: t("mrnoteWorkspace.canvasAi.title"), undo: run.inverse, redo: run.redo ?? [] });
      setResult({ created: run.created ?? 0, inverse: run.inverse ?? [], remaining: run.remaining ?? [] });
      // the whole board in view, gliding there -- unless the person moved the view meanwhile: then a button
      if ((run.created ?? 0) > 0) {
        if (!moved) fitCanvasToBoard(notebookId);
        else setOfferFit(true);
      }
    } catch (error) {
      setFailed(error instanceof Error ? error.message.slice(0, 120) : "failed");
    } finally {
      watching.current?.();
      watching.current = null;
      setWorking(false);
      setReading(false);
    }
  }, [notebookId, picture, prompt, t, working]);

  const more = useCallback(async () => {
    if (!result?.remaining.length) return;
    setWorking(true);
    try {
      const answer = await applyCanvasPlan(notebookId, result.remaining, canvasViewport());
      animateIncoming(answer.created, { stagger: 40 });
      runDesk(notebookId, answer.desk);
      if (answer.inverse.length) registerExternalUndo(notebookId, { label: t("mrnoteWorkspace.canvasAi.title"), undo: answer.inverse, redo: answer.redo ?? [] });
      setResult({ created: answer.created.length, inverse: answer.inverse, remaining: answer.remaining });
    } catch (error) {
      setFailed(error instanceof Error ? error.message.slice(0, 120) : "failed");
    } finally {
      setWorking(false);
    }
  }, [notebookId, result, t]);

  const undo = useCallback(async () => {
    if (!result?.inverse.length) return;
    setWorking(true);
    try {
      await undoCanvasAi(notebookId, result.inverse);
      setResult(null);
    } finally {
      setWorking(false);
    }
  }, [notebookId, result]);

  const readingHint = reading && typeof document !== "undefined" ? readingSpot(document) : null;

  return (
    <>
    {readingHint
      ? createPortal(
          <div className="mr-canvas-ai__reading" role="status" aria-live="polite" data-testid="canvas-ai-reading" style={{ left: readingHint.x, top: readingHint.y }}>
            {t("mrnoteWorkspace.canvasAi.reading")}
          </div>,
          document.body,
        )
      : null}
    <div
      ref={rootRef}
      className="mr-canvas-ai"
      role="dialog"
      aria-label={t("mrnoteWorkspace.canvasAi.title")}
      data-testid="canvas-ai-bar"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void take(event.dataTransfer?.files);
      }}
    >
      <div className="mr-canvas-ai__row">
        {picture ? (
          <button type="button" className="mr-canvas-ai__picture" onClick={() => setPicture(null)} data-testid="canvas-ai-picture" aria-label="×">
            {/* eslint-disable-next-line @next/next/no-img-element -- a pasted picture's own data URL */}
            <img src={picture} alt="" />
          </button>
        ) : null}
        <textarea
          ref={field}
          className="mr-canvas-ai__field"
          rows={1}
          value={prompt}
          placeholder={t("mrnoteWorkspace.canvasAi.placeholder")}
          disabled={working}
          data-testid="canvas-ai-prompt"
          onChange={(event) => setPrompt(event.target.value)}
          onPaste={(event) => {
            const files = event.clipboardData?.files;
            if (files && files.length) {
              event.preventDefault();
              void take(files);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void go();
            } else if (event.key === "Escape") {
              onClose?.();
            }
          }}
        />
        <button type="button" className="mr-canvas-ai__go" onClick={() => void go()} disabled={working || !prompt.trim()} data-testid="canvas-ai-go">
          {t("mrnoteWorkspace.canvasAi.go")}
        </button>
      </div>
      {working ? (
        <div className="mr-canvas-ai__status" role="status" data-testid="canvas-ai-working">
          {t("mrnoteWorkspace.canvasAi.working")}
        </div>
      ) : null}
      {failed ? (
        <div className="mr-canvas-ai__status" role="alert" data-testid="canvas-ai-failed">
          {failed === "canvas_ai_picture_unreadable" ? t("mrnoteWorkspace.canvasAi.pictureUnreadable") : t("mrnoteWorkspace.canvasAi.failed", { reason: failed })}
        </div>
      ) : null}
      {result && !working ? (
        <div className="mr-canvas-ai__status" role="status" data-testid="canvas-ai-done">
          <span>{t("mrnoteWorkspace.canvasAi.done", { count: result.created })}</span>
          {offerFit ? (
            <button type="button" onClick={() => { setOfferFit(false); fitCanvasToBoard(notebookId); }} data-testid="canvas-ai-view-board">
              {t("mrnoteWorkspace.canvasAi.viewBoard")}
            </button>
          ) : null}
          {result.inverse.length ? (
            <button type="button" onClick={() => void undo()} data-testid="canvas-ai-undo">
              {t("mrnoteWorkspace.canvasAi.undo")}
            </button>
          ) : null}
          {result.remaining.length ? (
            <>
              <span>{t("mrnoteWorkspace.canvasAi.more", { count: result.remaining.length })}</span>
              <button type="button" onClick={() => void more()} data-testid="canvas-ai-continue">
                {t("mrnoteWorkspace.canvasAi.continue")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
    </>
  );
}

export default CanvasAiBar;
