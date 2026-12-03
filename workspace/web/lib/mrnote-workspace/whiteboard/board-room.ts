/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiPost } from "@/lib/api";
import { realtimeSocketOrigin } from "@/lib/realtime/socket-origin";
import {
  LIVE_FRAME_SEND_INTERVAL_MS,
  LIVE_FRAME_SMOOTHING_MS,
  LIVE_FRAME_STALE_MS,
} from "@/lib/collaboration-windows/live-window-frame";

import type { BoardElement, XYWH } from "./model";
import type { BoardStore } from "./store";
import { trackRealtimeSocket, whenRealtimeTurn } from "@/lib/realtime-gate";

export interface BoardRoomTicket {
  ticket: string;
  expires_in_seconds: number;
  descriptor_id: string;
  authority_epoch: number;
  may_write: boolean;
}

export type BoardRoomStatus = "connecting" | "live" | "offline" | "unavailable";

export interface BoardRoomDependencies {
  ticket(notebookId: string): Promise<BoardRoomTicket>;
  socket(url: string): WebSocket;
  origin(): string | null;
}

const defaults: BoardRoomDependencies = {
  ticket: (notebookId) => apiPost<BoardRoomTicket>(`/api/v1/mrnote-workspace/canvas/${encodeURIComponent(notebookId)}/room-ticket`, {}),
  socket: (url) => trackRealtimeSocket(new WebSocket(url)),
  origin: realtimeSocketOrigin,
};

/** A remote frame, eased toward. */
interface LiveFrame {
  from: XYWH;
  to: XYWH;
  at: number;
  seen: number;
  end: boolean;
}

const TERMINAL_CODES = new Set([4401, 4403, 4404]);
const MAX_BACKOFF_MS = 30_000;

export class BoardRoom {
  status: BoardRoomStatus = "connecting";
  private socket: WebSocket | null = null;
  private stopped = false;
  private backoff = 1000;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private readonly frames = new Map<string, LiveFrame>();
  private raf: number | null = null;
  private lastSent = new Map<string, number>();
  private pendingSend = new Map<string, { xywh: XYWH; timer: ReturnType<typeof setTimeout> }>();
  private readonly statusListeners = new Set<(status: BoardRoomStatus) => void>();

  constructor(
    private readonly store: BoardStore,
    /** The layer's root (where an element's box is found to draw a remote frame on), and the ids this browser is moving itself (its own drag wins). */
    private readonly page: { root: { readonly current: HTMLElement | null }; moving: { readonly current: ReadonlySet<string> } },
    private readonly deps: BoardRoomDependencies = defaults,
  ) {}

  private nodeOf(id: string): HTMLElement | null {
    const root = this.page.root.current;
    if (!root) return null;
    for (const node of root.querySelectorAll<HTMLElement>("[data-board-id]")) if (node.dataset.boardId === id) return node;
    // a thing over a window is drawn in the canvas's layer after the windows (unified-z.ts)
    const above = root.closest(".wm-canvas-world")?.querySelector<HTMLElement>(":scope > [data-board-above]");
    if (above) for (const node of above.querySelectorAll<HTMLElement>("[data-board-id]")) if (node.dataset.boardId === id) return node;
    return null;
  }

  private movingHere(id: string): boolean {
    return this.page.moving.current.has(id);
  }

  onStatus(listener: (status: BoardRoomStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(status: BoardRoomStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.statusListeners.forEach((listener) => listener(status));
  }

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.socket?.close(1000, "left");
    this.socket = null;
    for (const pending of this.pendingSend.values()) clearTimeout(pending.timer);
    this.pendingSend.clear();
    if (this.raf !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(this.raf);
    this.raf = null;
    for (const id of [...this.frames.keys()]) this.settle(id);
  }

  private schedule(): void {
    if (this.stopped || this.retry) return;
    const wait = this.backoff;
    this.backoff = Math.min(MAX_BACKOFF_MS, this.backoff * 2);
    this.retry = setTimeout(() => {
      this.retry = null;
      // While no socket of the page can open: the page's turn (lib/realtime-gate).
      whenRealtimeTurn(() => {
        if (this.stopped) return false;
        void this.connect();
        return true;
      });
    }, wait);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const origin = this.deps.origin();
    if (!origin) {
      this.setStatus("unavailable");
      return;
    }
    this.setStatus("connecting");
    let ticket: BoardRoomTicket;
    try {
      ticket = await this.deps.ticket(this.store.notebookId);
    } catch (error) {
      // 404: not a member of the notebook (no room; the board is read by revision)
      const status = (error as { status?: number } | null)?.status;
      if (status === 404 || status === 403) {
        this.setStatus("unavailable");
        return;
      }
      this.setStatus("offline");
      this.schedule();
      return;
    }
    if (this.stopped) return;
    const url = `${origin}/api/v1/mrnote-workspace/ws/canvas-board/${encodeURIComponent(this.store.notebookId)}?ticket=${encodeURIComponent(ticket.ticket)}`;
    const socket = this.deps.socket(url);
    this.socket = socket;
    socket.onmessage = (event) => this.receive(typeof event.data === "string" ? event.data : "");
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      for (const id of [...this.frames.keys()]) this.settle(id);
      if (this.stopped) return;
      if (TERMINAL_CODES.has(event.code)) {
        this.setStatus("unavailable");
        return;
      }
      this.setStatus("offline");
      // what happened while away is read by revision
      void this.store.sync();
      this.schedule();
    };
  }

  private receive(raw: string): void {
    let message: { t?: string; [key: string]: unknown };
    try {
      message = JSON.parse(raw) as typeof message;
    } catch {
      return;
    }
    if (message.t === "ready") {
      this.backoff = 1000;
      this.setStatus("live");
      // anything committed between the last read and the socket's opening
      void this.store.sync();
      return;
    }
    if (message.t === "board") {
      const revision = Number(message.revision);
      const elements = Array.isArray(message.elements) ? (message.elements as (BoardElement & { deleted?: boolean })[]) : [];
      const held = this.store.revision;
      if (held !== null && revision > held + 1) {
        // a batch in between was missed: read by revision instead
        void this.store.sync();
        return;
      }
      this.store.merge({ revision, elements });
      for (const element of elements) this.settle(element.id);
      return;
    }
    if (message.t === "board-frame") {
      const id = String(message.id ?? "");
      const xywh = message.xywh as XYWH | undefined;
      if (!id || !Array.isArray(xywh) || xywh.length !== 4 || this.movingHere(id)) return;
      this.showFrame(id, xywh, Boolean(message.end));
    }
  }

  // ---- the others' frames ----------------------------------------------------------------

  private showFrame(id: string, to: XYWH, end: boolean): void {
    const now = performance.now();
    const current = this.frames.get(id);
    const element = this.store.get(id);
    const from = current ? this.position(current, now) : element?.xywh ?? to;
    this.frames.set(id, { from, to, at: now, seen: now, end });
    this.tick();
  }

  private position(frame: LiveFrame, now: number): XYWH {
    const t = Math.min(1, (now - frame.at) / LIVE_FRAME_SMOOTHING_MS);
    return frame.from.map((value, index) => value + ((frame.to[index] as number) - value) * t) as XYWH;
  }

  private tick(): void {
    if (this.raf !== null || typeof requestAnimationFrame === "undefined") return;
    this.raf = requestAnimationFrame(() => {
      this.raf = null;
      const now = performance.now();
      let again = false;
      for (const [id, frame] of this.frames) {
        const node = this.nodeOf(id);
        if (!node) continue;
        const [x, y, w, h] = this.position(frame, now);
        node.style.transform = `translate(${x}px, ${y}px)`;
        node.style.width = `${w}px`;
        node.style.height = `${h}px`;
        if (now - frame.at < LIVE_FRAME_SMOOTHING_MS) again = true;
        else if (now - frame.seen > LIVE_FRAME_STALE_MS) this.settle(id);
        else again = again || !frame.end;
      }
      if (again) this.tick();
    });
  }

  /** The element's box goes back to what the store holds (the committed batch, or nothing came). */
  private settle(id: string): void {
    if (!this.frames.delete(id)) return;
    const node = this.nodeOf(id);
    const element = this.store.get(id);
    if (!node || !element) return;
    const [x, y, w, h] = element.xywh;
    node.style.transform = `translate(${x}px, ${y}px)`;
    node.style.width = `${w}px`;
    node.style.height = `${h}px`;
  }

  // ---- this browser's frames ---------------------------------------------------------------

  /** A frame of this person's drag: sent about once a display frame, the last one always. */
  sendFrame(id: string, xywh: XYWH, end = false): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return;
    const now = performance.now();
    const last = this.lastSent.get(id) ?? 0;
    const waiting = this.pendingSend.get(id);
    if (waiting) clearTimeout(waiting.timer);
    const send = (box: XYWH, isEnd: boolean) => {
      this.pendingSend.delete(id);
      this.lastSent.set(id, performance.now());
      if (socket.readyState === 1) socket.send(JSON.stringify({ t: "board-frame", id, xywh: box.map((value) => Math.round(value * 10) / 10), end: isEnd }));
    };
    if (end || now - last >= LIVE_FRAME_SEND_INTERVAL_MS) {
      send(xywh, end);
      return;
    }
    this.pendingSend.set(id, { xywh, timer: setTimeout(() => send(xywh, false), LIVE_FRAME_SEND_INTERVAL_MS - (now - last)) });
  }
}
