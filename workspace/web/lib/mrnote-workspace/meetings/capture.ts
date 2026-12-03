/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export type SystemAudioState = "on" | "unavailable" | "denied" | "off";

export interface MeetingFrame {
  pcm: Int16Array;
  rms: number;
  peak: number;
}

export interface MeetingCapture {
  readonly systemAudio: SystemAudioState;
  /** The computer's sound has carried any signal so far (a refused macOS permission gives a silent stream). */
  systemHeard(): boolean;
  readonly mimeType: string;
  pause(): void;
  resume(): void;
  /** Ends the capture; resolves with the local recording (null when the browser cannot record). */
  stop(): Promise<Blob | null>;
  /** Stops at once, dropping the recording (an error, the page closing). */
  abort(): void;
}

export interface MeetingCaptureOptions {
  includeSystemAudio: boolean;
  onFrame(frame: MeetingFrame): void;
  /** The microphone went away (unplugged, permission withdrawn). */
  onEnded?(): void;
}

interface DesktopBridge {
  platform?: string;
  prepareSystemAudio?: () => Promise<{ ok: boolean; reason?: string }>;
}

function desktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { mraiDesktop?: DesktopBridge }).mraiDesktop;
  return bridge ?? null;
}

/** Whether this window can add the computer's own sound (the desktop app that offers it). */
export function systemAudioOffered(): boolean {
  return typeof desktopBridge()?.prepareSystemAudio === "function";
}

const MIC_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  // a meeting is heard through speakers as often as headphones: the browser's echo cancelling keeps the
  // far side from being transcribed twice when it comes back through the microphone
  echoCancellation: true,
  noiseSuppression: false,
  autoGainControl: true,
};

const WORKLET_URL = "/dictation-capture-worklet.js";
const RECORDER_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

async function systemAudioStream(): Promise<{ stream: MediaStream | null; state: SystemAudioState }> {
  const bridge = desktopBridge();
  if (!bridge?.prepareSystemAudio) return { stream: null, state: "unavailable" };
  try {
    const prepared = await bridge.prepareSystemAudio();
    if (!prepared?.ok) return { stream: null, state: prepared?.reason === "denied" ? "denied" : "unavailable" };
    // getDisplayMedia must ask for video; the app answers with its own window and drops nothing else in
    // the app's own sound (a video playing in MR Note, its own alerts) stays out of the computer's sound:
    
    // was not in the loopback); `restrictOwnAudio` asks the same of the platforms that honour it (Windows)
    const display = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { restrictOwnAudio: true, suppressLocalAudioPlayback: false } as MediaTrackConstraints,
    });
    for (const track of display.getVideoTracks()) {
      track.stop();
      display.removeTrack(track);
    }
    if (!display.getAudioTracks().length) return { stream: null, state: "denied" };
    return { stream: display, state: "on" };
  } catch {
    return { stream: null, state: "denied" };
  }
}

export async function startMeetingCapture(options: MeetingCaptureOptions): Promise<MeetingCapture> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) throw new Error("microphone_unavailable");
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) throw new Error("microphone_unavailable");
  const context = new Context();
  // resumed inside the press, before anything is awaited (Safari counts it as the gesture's)
  const resumed = context.resume().catch(() => undefined);
  let mic: MediaStream;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS });
  } catch (error) {
    void context.close().catch(() => undefined);
    throw error instanceof DOMException && error.name === "NotAllowedError" ? new Error("microphone_denied") : new Error("microphone_unavailable");
  }
  let system: { stream: MediaStream | null; state: SystemAudioState } = { stream: null, state: "off" };
  if (options.includeSystemAudio) system = await systemAudioStream();
  await resumed;

  const mix = context.createGain();
  mix.channelCount = 1;
  mix.channelCountMode = "explicit";
  mix.channelInterpretation = "speakers";
  const sources: AudioNode[] = [context.createMediaStreamSource(mic)];
  let systemProbe: AnalyserNode | null = null;
  if (system.stream) {
    const source = context.createMediaStreamSource(system.stream);
    sources.push(source);
    systemProbe = context.createAnalyser();
    systemProbe.fftSize = 512;
    source.connect(systemProbe);
  }
  for (const source of sources) source.connect(mix);
  let heard = false;
  const probeBuffer = new Float32Array(512);

  let paused = false;
  let stopped = false;
  let worklet: AudioWorkletNode | null = null;
  let script: ScriptProcessorNode | null = null;
  const sink = context.createGain();
  sink.gain.value = 0;
  sink.connect(context.destination);
  try {
    await context.audioWorklet.addModule(WORKLET_URL);
    worklet = new AudioWorkletNode(context, "dictation-capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
    worklet.port.onmessage = (event: MessageEvent<MeetingFrame>) => {
      if (!paused && !stopped && event.data?.pcm) options.onFrame(event.data);
    };
    mix.connect(worklet);
    worklet.connect(sink);
  } catch {
    // no AudioWorklet (an old engine): the main thread resamples, as the dictation's fallback does
    const { createResamplerState, resample, toPcm16 } = await import("@/lib/dictation/pcm-resampler");
    const state = createResamplerState(context.sampleRate);
    script = context.createScriptProcessor(2048, 1, 1);
    let pending: number[] = [];
    script.onaudioprocess = (event) => {
      if (paused || stopped) return;
      resample(state, event.inputBuffer.getChannelData(0), (sample: number) => pending.push(sample));
      while (pending.length >= 960) {
        const chunk = pending.slice(0, 960);
        pending = pending.slice(960);
        let energy = 0;
        let peak = 0;
        const pcm = new Int16Array(chunk.length);
        chunk.forEach((value, index) => {
          energy += value * value;
          peak = Math.max(peak, Math.abs(value));
          pcm[index] = toPcm16(value);
        });
        options.onFrame({ pcm, rms: Math.sqrt(energy / chunk.length), peak });
      }
    };
    mix.connect(script);
    script.connect(sink);
  }

  // the local recording of the same mix
  const destination = context.createMediaStreamDestination();
  mix.connect(destination);
  const mimeType = typeof MediaRecorder !== "undefined" ? RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "" : "";
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  if (typeof MediaRecorder !== "undefined") {
    try {
      recorder = mimeType ? new MediaRecorder(destination.stream, { mimeType, audioBitsPerSecond: 32_000 }) : new MediaRecorder(destination.stream);
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      });
      recorder.start(5_000);
    } catch {
      recorder = null;
    }
  }

  const micTrack = mic.getAudioTracks()[0];
  const onEnded = () => {
    if (!stopped) options.onEnded?.();
  };
  micTrack?.addEventListener("ended", onEnded);

  const release = () => {
    stopped = true;
    micTrack?.removeEventListener("ended", onEnded);
    for (const track of [...mic.getTracks(), ...(system.stream?.getTracks() ?? [])]) track.stop();
    worklet?.port.postMessage("stop");
    for (const node of [...sources, systemProbe, mix, worklet, script, sink, destination]) {
      try {
        node?.disconnect();
      } catch {
        // already apart
      }
    }
    void context.close().catch(() => undefined);
  };

  return {
    systemAudio: system.state,
    systemHeard() {
      if (heard || !systemProbe || stopped) return heard;
      systemProbe.getFloatTimeDomainData(probeBuffer);
      for (const value of probeBuffer) {
        if (Math.abs(value) > 1e-4) {
          heard = true;
          break;
        }
      }
      return heard;
    },
    mimeType: recorder?.mimeType || mimeType,
    pause() {
      paused = true;
      if (recorder?.state === "recording") recorder.pause();
    },
    resume() {
      paused = false;
      if (recorder?.state === "paused") recorder.resume();
    },
    stop() {
      if (!recorder || recorder.state === "inactive") {
        release();
        return Promise.resolve(chunks.length ? new Blob(chunks, { type: mimeType || "audio/webm" }) : null);
      }
      const active = recorder;
      return new Promise<Blob | null>((resolve) => {
        active.addEventListener(
          "stop",
          () => {
            release();
            resolve(chunks.length ? new Blob(chunks, { type: active.mimeType || mimeType || "audio/webm" }) : null);
          },
          { once: true },
        );
        try {
          active.stop();
        } catch {
          release();
          resolve(chunks.length ? new Blob(chunks, { type: mimeType || "audio/webm" }) : null);
        }
      });
    },
    abort() {
      try {
        if (recorder && recorder.state !== "inactive") recorder.stop();
      } catch {
        // stopping anyway
      }
      chunks.length = 0;
      release();
    },
  };
}

/** The file name and extension a recording uploads under. */
export function recordingFileName(mimeType: string, startedAt: Date): File["name"] {
  const extension = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
  const stamp = startedAt.toISOString().slice(0, 16).replace(/[:T]/gu, "-");
  return `meeting-${stamp}.${extension}`;
}
