"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import type { BoardElement, XYWH } from "@/lib/mrnote-workspace/whiteboard/model";
import { pictureFormat, type PictureCrop } from "@/lib/mrnote-workspace/whiteboard/image-format";
import { canvasImageUrl } from "@/lib/mrnote-workspace/whiteboard/client";

import styles from "./whiteboard.module.css";

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
/** The least part kept, as a fraction of the picture. */
const MIN_PART = 0.04;

/** The element's box for a crop, the picture's scale kept (the full picture's place stays). */
export function boxForCrop(element: BoardElement, crop: PictureCrop): XYWH {
  const current = pictureFormat(element).crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const [x, y, w, h] = element.xywh;
  const fullW = w / current.w;
  const fullH = h / current.h;
  const originX = x - current.x * fullW;
  const originY = y - current.y * fullH;
  return [Math.round(originX + crop.x * fullW), Math.round(originY + crop.y * fullH), Math.max(8, Math.round(crop.w * fullW)), Math.max(8, Math.round(crop.h * fullH))];
}

export function BoardCropOverlay(props: { element: BoardElement; scale(): number; onCommit(crop: PictureCrop | null): void; onDraft?(crop: PictureCrop): void }) {
  const { element } = props;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const attachment = String(element.data.attachment ?? "");
    if (attachment) void canvasImageUrl(attachment).then((next) => live && setUrl(next)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [element.data.attachment]);
  const start = pictureFormat(element).crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const [crop, setCrop] = useState<PictureCrop>(start);
  const cropRef = useRef(crop);
  const finished = useRef(false);
  cropRef.current = crop;
  const [, , w, h] = element.xywh;
  // the whole picture, in the element's own px (its box is the part kept at the start)
  const fullW = w / start.w;
  const fullH = h / start.h;

  // Enter / Esc and a press outside end it
  useEffect(() => {
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      const kept = cropRef.current;
      props.onCommit(kept.x <= 0.0005 && kept.y <= 0.0005 && kept.w >= 0.999 && kept.h >= 0.999 ? null : kept);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish();
      }
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-board-crop], [data-whiteboard-toolbar]")) return;
      finish();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drag = (handle: Handle) => (event: ReactPointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const scale = props.scale();
    const x0 = event.clientX;
    const y0 = event.clientY;
    const from = cropRef.current;
    const move = (moved: PointerEvent) => {
      const dx = (moved.clientX - x0) / scale / fullW;
      const dy = (moved.clientY - y0) / scale / fullH;
      let { x, y, w: cw, h: ch } = from;
      if (handle.includes("w")) {
        const nx = Math.min(Math.max(0, from.x + dx), from.x + from.w - MIN_PART);
        cw = from.w + (from.x - nx);
        x = nx;
      }
      if (handle.includes("e")) cw = Math.min(Math.max(MIN_PART, from.w + dx), 1 - from.x);
      if (handle.includes("n")) {
        const ny = Math.min(Math.max(0, from.y + dy), from.y + from.h - MIN_PART);
        ch = from.h + (from.y - ny);
        y = ny;
      }
      if (handle.includes("s")) ch = Math.min(Math.max(MIN_PART, from.h + dy), 1 - from.y);
      setCrop({ x, y, w: cw, h: ch });
      // (ended from outside -- Crop pressed again -- the layer keeps what was cropped)
      props.onDraft?.({ x, y, w: cw, h: ch });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // drawn in the element's own px: the whole picture placed so the part kept at the start lies on the box
  const left = -start.x * fullW;
  const top = -start.y * fullH;
  return (
    <div className={styles.cropOverlay} data-board-crop="" data-testid="whiteboard-crop" style={{ left, top, width: fullW, height: fullH }} onPointerDown={(event) => event.stopPropagation()}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed attachment address */}
      {url ? <img className={styles.cropWhole} src={url} alt="" draggable={false} /> : null}
      <div
        className={styles.cropPart}
        data-testid="whiteboard-crop-part"
        style={{ left: crop.x * fullW, top: crop.y * fullH, width: crop.w * fullW, height: crop.h * fullH }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed attachment address */}
        {url ? <img className={styles.cropKept} src={url} alt="" draggable={false} style={{ left: -crop.x * fullW, top: -crop.y * fullH, width: fullW, height: fullH }} /> : null}
      </div>
      {
}
      <div className={styles.cropFrame} style={{ left: crop.x * fullW, top: crop.y * fullH, width: crop.w * fullW, height: crop.h * fullH }}>
        {HANDLES.map((handle) => (
          <span key={handle} className={styles.cropHandle} data-handle={handle} data-testid={`whiteboard-crop-${handle}`} onPointerDown={drag(handle)} />
        ))}
      </div>
    </div>
  );
}
