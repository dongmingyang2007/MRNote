/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { realtimeSocketOrigin } from "@/lib/realtime/socket-origin";

import { meetingApi, meetingErrorCode, type TranscriptSegment } from "./api";
import { recordingFileName, startMeetingCapture, type MeetingCapture, type SystemAudioState } from "./capture";

export type RecorderPhase = "starting" | "recording" | "paused" | "stopping" | "uploading" | "finished" | "error";
export type RecorderLink = "connecting" | "live" | "reconnecting" | "offline";

export interface RecorderSnapshot {
  readonly recordingId: string;
  readonly pageId: string;
  readonly phase: RecorderPhase;
  readonly link: RecorderLink;
  readonly startedAt: number;
  readonly elapsedMs: number;
  /** 0..1, the last frame's loudness (for the meter). */
  readonly level: number;
  readonly partial: string;
  readonly segments: readonly TranscriptSegment[];
  readonly systemAudio: SystemAudioState;
  /** The computer's sound carried a signal at least once (false all along: a refused permission, or silence). */
  readonly systemHeard: boolean;
  readonly error: string | null;
  /** The day's limit ended the recording. */
  readonly limited: boolean;
}

type Listener = (snapshot: RecorderSnapshot) => void;

const MAX_BACKLOG_FRAMES = Math.ceil(120_000 / 60);
const STOP_WAIT_MS = 15_000;

class MeetingRecorder {
  private listeners = new Set<Listener>();
  private capture: MeetingCapture | null = null;
  private socket: WebSocket | null = null;
  private ready = false;
  private backlog: ArrayBuffer[] = [];
  private pausedAt: number | null = null;
  private pausedTotal = 0;
  private reconnects = 0;
  private stopResolve: (() => void) | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  state: RecorderSnapshot;

  constructor(recordingId: string, pageId: string, known: readonly TranscriptSegment[]) {
    this.state = {
      recordingId,
      pageId,
      phase: "starting",
      link: "connecting",
      startedAt: Date.now(),
      elapsedMs: 0,
      level: 0,
      partial: "",
      segments: known,
      systemAudio: "off",
      systemHeard: false,
      error: null,
      limited: false,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  get watchers(): number {
    return this.listeners.size;
  }

  private set(patch: Partial<RecorderSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of Array.from(this.listeners)) listener(this.state);
    renderFloatingBar();
  }

  private elapsed(): number {
    const now = Date.now();
    const paused = this.pausedTotal + (this.pausedAt !== null ? now - this.pausedAt : 0);
    return Math.max(0, now - this.state.startedAt - paused);
  }

  async start(includeSystemAudio: boolean): Promise<void> {
    try {
      this.capture = await startMeetingCapture({
        includeSystemAudio,
        onFrame: (frame) => {
          this.state = { ...this.state, level: Math.min(1, frame.peak * 1.4) };
          const buffer = frame.pcm.buffer.slice(frame.pcm.byteOffset, frame.pcm.byteOffset + frame.pcm.byteLength) as ArrayBuffer;
          if (this.ready && this.socket?.readyState === WebSocket.OPEN) this.socket.send(buffer);
          else if (this.backlog.length < MAX_BACKLOG_FRAMES) this.backlog.push(buffer);
        },
        onEnded: () => void this.stop(),
      });
    } catch (error) {
      this.set({ phase: "error", error: error instanceof Error ? error.message : "microphone_unavailable" });
      throw error;
    }
    this.set({ phase: "recording", systemAudio: this.capture.systemAudio, startedAt: Date.now() });
    this.tick = setInterval(() => this.set({ elapsedMs: this.elapsed(), systemHeard: this.state.systemHeard || !!this.capture?.systemHeard() }), 250);
    window.addEventListener("beforeunload", this.warnBeforeLeaving);
    void this.connect();
  }

  private warnBeforeLeaving = (event: BeforeUnloadEvent) => {
    if (this.state.phase === "recording" || this.state.phase === "paused" || this.state.phase === "uploading") {
      event.preventDefault();
      event.returnValue = "";
    }
  };

  private async connect(): Promise<void> {
    if (this.closed) return;
    const origin = realtimeSocketOrigin();
    if (!origin) {
      this.set({ link: "offline" });
      return;
    }
    let ticket: string;
    try {
      ticket = (await meetingApi.liveTicket(this.state.recordingId)).ticket;
    } catch (error) {
      const code = meetingErrorCode(error);
      if (code === "meeting_daily_limit_reached") {
        this.set({ limited: true });
        void this.stop();
        return;
      }
      this.retryLater();
      return;
    }
    const socket = new WebSocket(`${origin}/api/v1/mrnote-workspace/ws/meetings/${encodeURIComponent(this.state.recordingId)}?ticket=${encodeURIComponent(ticket)}`);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.ready = false;
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let message: { type?: string; text?: string; segment?: TranscriptSegment; code?: string } = {};
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "ready") {
        this.ready = true;
        this.reconnects = 0;
        if (this.pausedAt !== null) socket.send(JSON.stringify({ type: "pause" }));
        for (const frame of this.backlog.splice(0)) socket.send(frame);
        this.set({ link: "live" });
      } else if (message.type === "partial") {
        this.set({ partial: String(message.text ?? "") });
      } else if (message.type === "segment" && message.segment) {
        const known = this.state.segments;
        const segment = message.segment;
        this.set({ partial: "", segments: known.some((one) => one.index === segment.index) ? known : [...known, segment] });
      } else if (message.type === "reconnecting") {
        this.set({ link: "reconnecting" });
      } else if (message.type === "limit") {
        this.set({ limited: true });
        void this.stop();
      } else if (message.type === "stopped") {
        this.stopResolve?.();
      } else if (message.type === "error" && message.code) {
        this.set({ error: message.code });
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.ready = false;
      this.socket = null;
      this.stopResolve?.();
      if (this.closed || this.state.phase === "stopping" || this.state.phase === "uploading" || this.state.phase === "finished") return;
      this.set({ link: "reconnecting" });
      this.retryLater();
    };
  }

  private retryLater(): void {
    if (this.closed) return;
    this.reconnects += 1;
    const wait = Math.min(15_000, 500 * 2 ** Math.min(this.reconnects, 5));
    setTimeout(() => void this.connect(), wait);
  }

  pause(): void {
    if (this.state.phase !== "recording") return;
    this.pausedAt = Date.now();
    this.capture?.pause();
    if (this.ready) this.socket?.send(JSON.stringify({ type: "pause" }));
    this.set({ phase: "paused", level: 0, elapsedMs: this.elapsed() });
  }

  resume(): void {
    if (this.state.phase !== "paused") return;
    if (this.pausedAt !== null) this.pausedTotal += Date.now() - this.pausedAt;
    this.pausedAt = null;
    this.capture?.resume();
    if (this.ready) this.socket?.send(JSON.stringify({ type: "resume" }));
    this.set({ phase: "recording", elapsedMs: this.elapsed() });
  }

  /** Stop: the last sentence heard, the recording uploaded for the final transcript, the note finished. */
  async stop(): Promise<void> {
    if (this.state.phase === "stopping" || this.state.phase === "uploading" || this.state.phase === "finished") return;
    if (this.pausedAt !== null) this.pausedTotal += Date.now() - this.pausedAt;
    this.pausedAt = null;
    this.set({ phase: "stopping", level: 0, elapsedMs: this.elapsed() });
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    const said = new Promise<void>((resolve) => {
      this.stopResolve = resolve;
      setTimeout(resolve, STOP_WAIT_MS);
    });
    const socket = this.socket;
    if (socket && socket.readyState === WebSocket.OPEN) {
      for (const frame of this.backlog.splice(0)) socket.send(frame);
      socket.send(JSON.stringify({ type: "stop" }));
    } else {
      this.stopResolve?.();
    }
    const recorded = this.capture ? await this.capture.stop() : null;
    await said;
    this.closed = true;
    socket?.close();
    this.set({ phase: "uploading" });
    const id = this.state.recordingId;
    try {
      if (!recorded || recorded.size === 0) throw new Error("no_recording");
      const file = new File([recorded], recordingFileName(recorded.type, new Date(this.state.startedAt)), { type: recorded.type.split(";")[0] || "audio/webm" });
      const attachment = await meetingApi.upload(this.state.pageId, file);
      await meetingApi.transcribe(id, attachment);
    } catch {
      // the note finishes with the live transcript (the server does it by itself after a while, too)
      await meetingApi.finish(id).catch(() => undefined);
    }
    window.removeEventListener("beforeunload", this.warnBeforeLeaving);
    this.set({ phase: "finished" });
    recorders.delete(id);
    renderFloatingBar();
  }

  abort(): void {
    this.closed = true;
    if (this.tick) clearInterval(this.tick);
    this.capture?.abort();
    this.socket?.close();
    window.removeEventListener("beforeunload", this.warnBeforeLeaving);
    recorders.delete(this.state.recordingId);
    renderFloatingBar();
  }
}

const recorders = new Map<string, MeetingRecorder>();

export function meetingRecorder(recordingId: string): MeetingRecorder | null {
  return recorders.get(recordingId) ?? null;
}

/** Starts recording `recordingId` in this window (the microphone asked for now, inside the press). */
export async function startMeetingRecorder(input: {
  recordingId: string;
  pageId: string;
  includeSystemAudio: boolean;
  known?: readonly TranscriptSegment[];
}): Promise<MeetingRecorder> {
  const existing = recorders.get(input.recordingId);
  if (existing) return existing;
  const recorder = new MeetingRecorder(input.recordingId, input.pageId, input.known ?? []);
  recorders.set(input.recordingId, recorder);
  try {
    await recorder.start(input.includeSystemAudio);
  } catch (error) {
    recorders.delete(input.recordingId);
    throw error;
  }
  return recorder;
}

export function anyMeetingRecording(): boolean {
  return Array.from(recorders.values()).some((recorder) => recorder.state.phase === "recording" || recorder.state.phase === "paused");
}

export type { MeetingRecorder };

// ---------------------------------------------------------------------------
// The bar shown while a meeting records and no block on screen shows it

interface BarWords {
  recording: string;
  paused: string;
  stop: string;
   
  pause?: string;
  resume?: string;
}

let barWords: BarWords | null = null;
let bar: HTMLElement | null = null;

/** The bar's words, in the page's language (set by any block view). */
export function setFloatingBarWords(words: BarWords): void {
  barWords = words;
}

export function clockOf(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const two = (value: number) => String(value).padStart(2, "0");
  return hours ? `${hours}:${two(minutes)}:${two(secs)}` : `${two(minutes)}:${two(secs)}`;
}

function renderFloatingBar(): void {
  if (typeof document === "undefined") return;
  const unseen = Array.from(recorders.values()).find(
    (recorder) => recorder.watchers === 0 && (recorder.state.phase === "recording" || recorder.state.phase === "paused"),
  );
  if (!unseen) {
    bar?.remove();
    bar = null;
    return;
  }
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "mr-meeting-bar";
    bar.setAttribute("role", "status");
    bar.dataset.testid = "meeting-floating-bar";
    document.body.appendChild(bar);
  }
  const words = barWords ?? { recording: "Recording", paused: "Paused", stop: "Stop" };
  bar.replaceChildren();
  const dot = document.createElement("span");
  dot.className = unseen.state.phase === "paused" ? "mr-meeting-bar__dot is-paused" : "mr-meeting-bar__dot";
  const label = document.createElement("span");
  label.textContent = `${unseen.state.phase === "paused" ? words.paused : words.recording} · ${clockOf(unseen.state.elapsedMs)}`;
  const stop = document.createElement("button");
  stop.type = "button";
  stop.className = "mr-meeting-bar__stop";
  stop.textContent = words.stop;
  stop.addEventListener("click", () => void unseen.stop());
  const paused = unseen.state.phase === "paused";
  const hold = document.createElement("button");
  hold.type = "button";
  hold.className = "mr-meeting-bar__hold";
  hold.dataset.testid = "meeting-floating-bar-hold";
  hold.textContent = (paused ? words.resume : words.pause) ?? (paused ? "Resume" : "Pause");
  hold.addEventListener("click", () => (paused ? unseen.resume() : unseen.pause()));
  bar.append(dot, label, hold, stop);
}
