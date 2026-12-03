"use client";













/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { meetingApi, meetingErrorCode, uploadableMeetingFile, MEETING_UPLOAD_ACCEPT, type MeetingRecording, type MeetingSettings, type MeetingSummary, type MeetingSummaryDraft, type SummaryPoint, type TranscriptSegment } from "@/lib/mrnote-workspace/meetings/api";
import { systemAudioOffered } from "@/lib/mrnote-workspace/meetings/capture";
import { clockOf, meetingRecorder, setFloatingBarWords, startMeetingRecorder, type RecorderSnapshot } from "@/lib/mrnote-workspace/meetings/recorder";
import { defaultMeetingTab, meetingBlockState, meetingPollInterval, mergeSegments, speakerName, type MeetingTab } from "@/lib/mrnote-workspace/meetings/state";

import { MEETING_CITE_EVENT, MEETING_TEMPLATES, type MeetingTemplate, type MrMeetingNotesAttrs } from "./meetingNotesSpecs";
import { MeetingFailure } from "./MeetingFailure";
import { MeetingPeople, MeetingWhen, MeetingProperties, MeetingSettingsButton, MeetingSplitStart, MeetingTitleIcon, consentAutoplay, consentChoiceMade, meetingMenu, openEventPicker, setConsentAutoplay, speakConsent, type MeetingMode } from "./MeetingPageChrome";
import { readEventLink } from "@/lib/mrnote-workspace/meetings/events";
import { meetingPeopleOf, wallTime, type MeetingPerson } from "@/lib/mrnote-workspace/meetings/schedule";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import type { MeetingEvent } from "@/lib/mrnote-workspace/workspace/meeting-notes";
import { SlidingSegmentedControl, type SlidingSegmentOption } from "@/components/console/SlidingSegmentedControl";
import { GlassButton } from "@/components/console/glass/GlassButton";
import { Checkbox, Select } from "@/components/ui/FieldControls";
import { Copy, Expand, Link, Mail, NotebookPen, Play, ScrollText, Sparkles, UserPlus, Volume2, WandSparkles } from "@/components/office-ribbon/icons/houseIcons";
import { apiFetchRaw } from "@/lib/api";
import type { MeetingPageInfo } from "@/lib/mrnote-workspace/meetings/pages";
import { agendaLines } from "@/lib/mrnote-workspace/meetings/summary-blocks";
import { askAiQuestion } from "@/lib/mrnote-workspace/workspace/events";
import { localizedAppHref } from "@/lib/chat-memory";
import { publishedLink, publishState, publishWithToast, unpublishWithToast } from "@/lib/workspace-objects/publish";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface MeetingNotesPanelProps {
  attrs: MrMeetingNotesAttrs;
  editable: boolean;
  pageId: string | null;
  t: Translate;
  locale: string;
  tab: MeetingTab | null;
  onTab(tab: MeetingTab): void;
  transcriptHost: HTMLElement;
  highlight: readonly number[];
  /** State written as it goes: out of Undo. */
  onAttrs(patch: Partial<MrMeetingNotesAttrs>): void;
  /** The person's own change (the title): in Undo. */
  onUserAttrs(patch: Partial<MrMeetingNotesAttrs>): void;
  applySummary(summary: MeetingSummary, version: number, template: string): boolean;
  /** The drafted agenda put in the notes under ``heading`` (让 AI 起草议程). */
  insertAgenda?(heading: string, lines: readonly string[]): boolean;
  pickTemplatePage(): Promise<{ id: string; title: string } | null>;
  windowId: string;
  /** Asked to open the consent step at once (Join and transcribe). */
  autoStart: boolean;
  /** The ask to start is taken (once the block starts it). */
  onAutoStarted?(): void;
  



  mode: MeetingMode;
  /** The meeting's page (title, filed in, date, attendees, event), for "page" and "embedded". */
  meeting: MeetingPageInfo | null;
  onMeetingPatch(patch: { title?: string; date?: string; attendees?: string }): Promise<void>;
  /** "以全页打开": the meeting's page beside this one (an inline block is made a meeting page first). */
  onOpenPage(): void;
  /** "删除": the meeting taken out of this place (and, for a meeting page, the meeting to the trash with its row);
   * `withEvent`: its calendar event deleted too (else only the link goes). */
  onDelete(withEvent: boolean): void;
  /** Its time and attendees set: the calendar event made or changed (CONTRACTS 15.3.1 v1.3). */
  onSchedule?(patch: { start?: string; end?: string; allDay?: boolean; people?: MeetingPerson[] }): void;
  /** The notebook its attendees are picked from. */
  notebookId?: string | null;
  /** The words of a part (the copy button). */
  partText(part: "summary" | "notes"): string;
  /** The area under the parts and transcript where the footer goes. */
  footerHost: HTMLElement;
   
  canOpenPage?: boolean;
  /** 关联日历: the event picked (null: let go) -- a meeting page's link, or an inline block's own attribute. */
  onEvent?(event: MeetingEvent | null): void;
  /** 已归档到 changed (a meeting page). */
  onRefile?(databaseId: string): void;
}

const K = (key: string) => `mrnoteWorkspace.meeting.${key}`;
const LANGUAGES = ["", "zh", "en", "ja", "ko", "es", "fr", "de", "ru", "pt", "it", "ar"];






const MEETING_STARTS_AT_ONCE = true;

/** The transcription languages, by their names in the reader's language ("" = detect). */
function useMeetingLanguages(t: Translate): Array<{ code: string; label: string }> {
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames(undefined, { type: "language" });
    } catch {
      names = null;
    }
    return LANGUAGES.map((code) => ({ code, label: code ? names?.of(code) ?? code : t(K("language.auto")) }));
  }, [t]);
}
const ERRORS = new Set(["microphone_denied", "microphone_unavailable", "meeting_daily_limit_reached", "meeting_consent_required", "ai_allowance_exhausted", "plan_limit_reached", "upload_type", "liveUnavailable"]);

function useRecorder(meetingId: string): RecorderSnapshot | null {
  const [snapshot, setSnapshot] = useState<RecorderSnapshot | null>(() => (meetingId ? meetingRecorder(meetingId)?.state ?? null : null));
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const recorder = meetingId ? meetingRecorder(meetingId) : null;
    if (!recorder) {
      setSnapshot(null);
      return undefined;
    }
    return recorder.subscribe(setSnapshot);
  }, [meetingId, epoch]);
  // a recorder started by this panel after it mounted
  useEffect(() => {
    if (!snapshot && meetingId && meetingRecorder(meetingId)) setEpoch((value) => value + 1);
  }, [meetingId, snapshot]);
  return snapshot;
}

/** How long a 重新生成 request is waited for before it is asked again (once). */
const REMAKE_TIMEOUT_MS = 20_000;

async function remakeWithRetry(id: string, template: string, pagePick: string | null): Promise<MeetingRecording> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await withTimeout(meetingApi.summary(id, template, pagePick), REMAKE_TIMEOUT_MS);
    } catch (failure) {
      // a refusal is the answer; a request that hung or never arrived is asked again once
      if (attempt >= 1 || (failure instanceof Error && failure.message !== "meeting_request_timeout" && (failure as { status?: number }).status)) throw failure;
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("meeting_request_timeout")), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (failure) => { clearTimeout(timer); reject(failure); });
  });
}

function useRecording(meetingId: string, pollEvery: (recording: MeetingRecording | null) => number | null): [MeetingRecording | null, (next: MeetingRecording) => void, () => void] {
  const [recording, setRecording] = useState<MeetingRecording | null>(null);
  const latest = useRef<MeetingRecording | null>(null);
  const [nudge, setNudge] = useState(0);
  const set = useCallback((next: MeetingRecording) => {
    latest.current = mergeSegments(latest.current, next);
    setRecording(latest.current);
  }, []);
  useEffect(() => {
    latest.current = null;
    setRecording(null);
  }, [meetingId]);
  useEffect(() => {
    if (!meetingId) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    const read = async () => {
      const known = latest.current;
      const since = known && known.status === "recording" && known.transcript_source === "live" ? known.segments.length : undefined;
      try {
        const next = await meetingApi.get(meetingId, since, controller.signal);
        if (!live) return;
        set(next);
      } catch {
        // not read this time (offline, the page closed): the next turn tries again
      }
      if (!live) return;
      const wait = pollEvery(latest.current);
      if (wait !== null) timer = setTimeout(() => void read(), wait);
    };
    void read();
    return () => {
      live = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
    // pollEvery is read through the latest recording each turn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId, nudge, set]);
  // (stable: the panel's effects that read the meeting again must not restart with every render -- the other
  
  const reread = useCallback(() => setNudge((value) => value + 1), []);
  // (the block's meeting changed -- an upload after a refused microphone: the last one's recording, failed, is never
  
  return [recording && recording.id === meetingId ? recording : null, set, reread];
}

function Meter({ level }: { level: number }) {
  const bars = [0.55, 0.8, 1, 0.8, 0.55];
  return (
    <span className="mr-meeting__meter" aria-hidden="true">
      {bars.map((weight, index) => (
        <span key={index} style={{ height: `${Math.max(2, Math.round(14 * Math.min(1, level * 1.6) * weight))}px` }} />
      ))}
    </span>
  );
}

function MicIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="5.6" y="1.8" width="4.8" height="8" rx="2.4" />
      <path d="M3.4 7.8a4.6 4.6 0 009.2 0M8 12.4v2" strokeLinecap="round" />
    </svg>
  );
}

export function MeetingNotesPanel(props: MeetingNotesPanelProps) {
  const { attrs, t, editable, pageId } = props;
  const recorder = useRecorder(attrs.meetingId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 加入我的任务's answer, said a moment (how many to-dos are now the reader's)
  const [claimed, setClaimed] = useState<number | null>(null);
  // 让 AI 起草议程 at work (one short call; the agenda lands in the notes)
  const [drafting, setDrafting] = useState(false);
  const insertAgenda = props.insertAgenda;
  const draftAgenda = useCallback(async () => {
    if (!pageId || !insertAgenda || drafting) return;
    setDrafting(true);
    setError(null);
    try {
      const { items } = await meetingApi.draftAgenda(pageId);
      if (!insertAgenda(t("mrnoteWorkspace.workspace.meetingNotes.agenda"), agendaLines(items, props.locale))) setError("agenda_unavailable");
    } catch (failure) {
      setError(meetingErrorCode(failure));
    } finally {
      setDrafting(false);
    }
  }, [drafting, insertAgenda, pageId, props.locale, t]);
  useEffect(() => {
    if (claimed === null) return undefined;
    const timer = setTimeout(() => setClaimed(null), 4000);
    return () => clearTimeout(timer);
  }, [claimed]);
  const [consentOpen, setConsentOpen] = useState(false);
  const [settings, setSettings] = useState<MeetingSettings | null>(null);
  const [language, setLanguage] = useState("");
  const languages = useMeetingLanguages(t);
  const [now, setNow] = useState(() => Date.now());
  const fileInput = useRef<HTMLInputElement | null>(null);
  const pollRef = useRef<(recording: MeetingRecording | null) => number | null>(() => null);
  const [recording, setRecording, reread] = useRecording(attrs.meetingId, (value) => pollRef.current(value));
  const state = meetingBlockState({
    status: attrs.status,
    meetingId: attrs.meetingId,
    summaryVersion: attrs.summaryVersion,
    recording,
    recorder,
    editable,
    now,
  });
  pollRef.current = (value) => meetingPollInterval(meetingBlockState({ status: attrs.status, meetingId: attrs.meetingId, summaryVersion: attrs.summaryVersion, recording: value, recorder, editable }), value);

  useEffect(() => {
    setFloatingBarWords({ recording: t(K("status.recording")), paused: t(K("status.paused")), stop: t(K("action.stop")), pause: t(K("action.pause")), resume: t(K("action.resume")) });
  }, [t]);

  // elapsed time of a meeting recorded in another window
  useEffect(() => {
    if (!state.live || state.recordingHere) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.live, state.recordingHere]);

  // when this window's recorder finishes, read the recording again (it is processing now)
  const recorderPhase = recorder?.phase;
  useEffect(() => {
    if (recorderPhase === "finished") reread();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorderPhase]);

  // the state the page shows to everyone (and the export): written as it changes, out of Undo
  const onAttrs = props.onAttrs;
  useEffect(() => {
    if (!editable || !attrs.meetingId) return;
    const status = state.view === "recording" || state.view === "paused" || state.view === "starting" ? "recording" : state.view === "failed" ? "failed" : state.view === "done" && recording && recording.summary_status !== "done" ? "done" : state.view === "transcribing" || state.view === "summarizing" || state.view === "uploading" || state.view === "stopping" ? "processing" : null;
    if (status && status !== attrs.status) onAttrs({ status });
  }, [attrs.meetingId, attrs.status, editable, onAttrs, recording, state.view]);

  // a summary newer than the page's: one window writes it (the server says which), else the server does
  const applying = useRef(0);
  const applySummary = props.applySummary;
  useEffect(() => {
    const version = state.summaryToApply;
    if (!editable || !version || !recording?.summary || applying.current === version) return;
    applying.current = version;
    const id = recording.id;
    const summary = recording.summary;
    const template = recording.template;
    void meetingApi
      .applyClaim(id, props.windowId, version)
      .then(async (claim) => {
        if (!claim.granted) return;
        if (applySummary(summary, version, template)) await meetingApi.applied(id, props.windowId, version);
      })
      .catch(() => {
        applying.current = 0;
      });
  }, [applySummary, editable, props.windowId, recording, state.summaryToApply]);

  // the first tab: the summary once there is one
  const hasSummary = attrs.summaryVersion > 0;
  const tab = props.tab ?? defaultMeetingTab(state.view, hasSummary);
  const onTab = props.onTab;
  useEffect(() => {
    if (props.tab === null) onTab(tab);
  }, [onTab, props.tab, tab]);
  const previousView = useRef(state.view);
  useEffect(() => {
    if (previousView.current !== "done" && state.view === "done" && hasSummary) onTab("summary");
    previousView.current = state.view;
  }, [hasSummary, onTab, state.view]);
  
  const shownSummary = useRef(attrs.summaryVersion);
  useEffect(() => {
    if (attrs.summaryVersion > shownSummary.current) onTab("summary");
    shownSummary.current = attrs.summaryVersion;
  }, [attrs.summaryVersion, onTab]);

  const openConsent = useCallback(async () => {
    if (!pageId) return;
    setError(null);
    setConsentOpen(true);
    try {
      setSettings(await meetingApi.settings(pageId));
    } catch {
      setSettings({ require_consent: false, consent_message: "", keep_audio: false, can_change: false });
    }
  }, [pageId]);


  const begin = useCallback(
    async (input: { consent: boolean; system: boolean; language: string }) => {
      if (!pageId || busy) return;
      setBusy(true);
      setError(null);
      try {
        const made = await meetingApi.start({
          page_id: pageId,
          source: "live",
          capture: input.system ? "mic_system" : "mic",
          language: input.language,
          consent_acknowledged: input.consent,
          
          template: (MEETING_TEMPLATES as readonly string[]).includes(attrs.template) && attrs.template !== "custom" ? attrs.template : "auto",
        });
        onAttrs({ meetingId: made.id, status: "recording" });
        setRecording(made);
        setConsentOpen(false);
        onTab("notes");
        try {
          await startMeetingRecorder({ recordingId: made.id, pageId, includeSystemAudio: input.system });
        } catch (failure) {
          setError(failure instanceof Error && ERRORS.has(failure.message) ? failure.message : "microphone_unavailable");
          const ended = await meetingApi.finish(made.id).catch(() => null);
          if (ended) setRecording(ended);
        }
      } catch (failure) {
        setError(meetingErrorCode(failure));
      } finally {
        setBusy(false);
      }
    },
    [attrs.template, busy, onAttrs, onTab, pageId, setRecording],
  );

  // the workspace's meeting settings, read ahead while a start is possible: a start asks nothing more unless the
  // workspace requires the acknowledgment
  useEffect(() => {
    if (!MEETING_STARTS_AT_ONCE || !pageId || !state.canStart || !editable || settings) return;
    let live = true;
    void meetingApi.settings(pageId).then((read) => { if (live) setSettings(read); }, () => undefined);
    return () => { live = false; };
  }, [editable, pageId, settings, state.canStart]);

  const [choosing, setChoosing] = useState(false);
  const startNow = useCallback(async () => {
    if (!MEETING_STARTS_AT_ONCE) return openConsent();
    if (!pageId || busy) return;
    let read = settings;
    if (!read) {
      read = await meetingApi.settings(pageId).catch(() => null);
      if (read) setSettings(read);
    }
    if (read?.require_consent) return openConsent();
    
    if (!consentChoiceMade()) {
      setChoosing(true);
      return;
    }
    
    if (consentAutoplay()) await speakConsent(read?.consent_message?.trim() || t(K("consent.defaultMessage")), language || props.locale);
    void begin({ consent: false, system: systemAudioOffered(), language });
  }, [begin, busy, language, openConsent, pageId, props.locale, settings, t]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (props.autoStart && !autoStarted.current && state.canStart) {
      autoStarted.current = true;
      props.onAutoStarted?.();
      void startNow();
    }
  }, [props, startNow, state.canStart]);

  const upload = useCallback(
    async (file: File) => {
      if (!pageId) return;
      if (!uploadableMeetingFile(file)) {
        setError("upload_type");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        // (the format chosen before the meeting is the summary's, for an upload as for a recording)
        const made = await meetingApi.start({
          page_id: pageId,
          source: "upload",
          template: (MEETING_TEMPLATES as readonly string[]).includes(attrs.template) && attrs.template !== "custom" ? attrs.template : "auto",
        });
        onAttrs({ meetingId: made.id, status: "processing" });
        setRecording(made);
        onTab("transcript");
        const attachment = await meetingApi.upload(pageId, file);
        setRecording(await meetingApi.transcribe(made.id, attachment));
      } catch (failure) {
        setError(meetingErrorCode(failure));
      } finally {
        setBusy(false);
      }
    },
    [attrs.template, onAttrs, onTab, pageId, setRecording],
  );

  const remake = useCallback(
    async (template: MeetingTemplate) => {
      if (!recording) return;
      let pagePick: string | null = null;
      if (template === "custom") {
        const picked = await props.pickTemplatePage();
        if (!picked) return;
        pagePick = picked.id;
      }
      setError(null);
      
      // and asked again once (the server makes one summary however many times it is asked)
      const before = recording;
      setRecording({ ...recording, summary_status: "pending", segments_from: 0 });
      onTab("summary");
      try {
        setRecording({ ...(await remakeWithRetry(recording.id, template, pagePick)), segments_from: 0 });
        reread();
      } catch (failure) {
        setRecording({ ...before, segments_from: 0 });
        setError(meetingErrorCode(failure));
      }
    },
    [onTab, props, recording, reread, setRecording],
  );

  const statusLine = (() => {
    const link = recorder?.link;
    switch (state.view) {
      case "starting":
        return <span className="mr-meeting__status"><span className="mr-meeting__spinner" />{t(K("status.starting"))}</span>;
      case "recording":
      case "paused":
        return (
          <span className="mr-meeting__status" data-testid="meeting-status">
            <span className={state.view === "paused" ? "mr-meeting__dot is-paused" : "mr-meeting__dot"} />
            {state.recordingHere ? (state.view === "paused" ? t(K("status.paused")) : link === "reconnecting" ? t(K("status.reconnecting")) : t(K("status.recording"))) : t(K("status.recordingElsewhere"))}
            <span data-testid="meeting-elapsed">{clockOf(state.elapsedMs)}</span>
            {state.recordingHere && state.view === "recording" ? <Meter level={recorder?.level ?? 0} /> : null}
          </span>
        );
      case "stopping":
      case "uploading":
      case "transcribing":
      case "summarizing":
        return <span className="mr-meeting__status" data-testid="meeting-status"><span className="mr-meeting__spinner" />{t(K(`status.${state.view}`))}</span>;
      case "done":
        
        return (
          <span className="mr-meeting__status" data-testid="meeting-status" data-summary-failed={recording?.summary_status === "failed" || undefined}>
            {t(K(recording?.summary_status === "failed" ? "status.summaryFailed" : "status.done"))}{state.elapsedMs ? ` · ${clockOf(state.elapsedMs)}` : ""}
          </span>
        );
      case "failed":
        return <span className="mr-meeting__status" data-testid="meeting-status">{t(K("status.failed"))}</span>;
      case "stopped":
        return <span className="mr-meeting__status" data-testid="meeting-status">{t(K("status.stopped"))}</span>;
      default:
        return null;
    }
  })();

  const controls: ReactNode = (() => {
    const live = recorder ? meetingRecorder(attrs.meetingId) : null;
    if (state.canStop && live) {
      return (
        <>
          {state.view === "paused" ? (
            <GlassButton size="compact" variant="secondary" onClick={() => live.resume()} data-testid="meeting-resume">{t(K("action.resume"))}</GlassButton>
          ) : (
            <GlassButton size="compact" variant="secondary" onClick={() => live.pause()} data-testid="meeting-pause">{t(K("action.pause"))}</GlassButton>
          )}
          <GlassButton size="compact" variant="primary" className="mr-meeting__stop" onClick={() => void live.stop()} data-testid="meeting-stop">{t(K("action.stop"))}</GlassButton>
        </>
      );
    }
    if (state.canStart && !consentOpen) {
      
      
      return (
        <MeetingSplitStart
          t={t}
          label={state.view === "failed" ? t(K("action.newRecording")) : t(K("action.start"))}
          disabled={busy || !pageId}
          title={MEETING_STARTS_AT_ONCE ? [systemAudioOffered() ? "" : t(K("capture.browserWarning")), t(K("consent.privacy"))].filter(Boolean).join("\n") : undefined}
          onStart={() => void startNow()}
          languages={languages}
          language={language}
          onLanguage={setLanguage}
        />
      );
    }
    return null;
  })();

  
  // the link was lost -- the meetingId never reached the page -- and the block showed nothing)
  const [unlinked, setUnlinked] = useState<{ id: string; status: string; started_at: string | null } | null>(null);
  useEffect(() => {
    if (!editable || attrs.meetingId || !pageId) { setUnlinked(null); return; }
    let live = true;
    void meetingApi.unlinked(pageId).then((rows) => { if (live) setUnlinked(rows[0] ?? null); }).catch(() => undefined);
    return () => { live = false; };
  }, [attrs.meetingId, editable, pageId]);

  
  // show until the finished one is in the page; failed, what was written stays with 重新生成
  // (`remote`: another window's 重新生成 heard by the light state read below -- its draft is read at once, before
  // this window's own read of the meeting says so)
  // (the summary version it started from: a newer one in the meeting ends it, so the finished summary shows at once)
  const [remote, setRemote] = useState<number | null>(null);
  const remoteNow = remote !== null && !!recording && recording.summary_version === remote && (state.view === "done" || state.view === "summarizing");
  const draftWanted = !!recording && (remoteNow || state.view === "summarizing" || recording.summary_status === "failed" || state.summaryToApply !== null);
  const draft = useSummaryDraft(attrs.meetingId, draftWanted, remoteNow || state.view === "summarizing");
  const draftFailed = !!recording && recording.summary_status === "failed" && draft.state === "failed";
  const draftShown = draftWanted && (remoteNow || state.view === "summarizing" || draftFailed || state.summaryToApply !== null);
  // a finished meeting's summary made again from another window (or by a collaborator): this one hears of it and
  // shows it as it comes (the light state read; only while this window is in sight)
  const shownVersion = recording?.summary_version ?? 0;
  useEffect(() => {
    
    if (!attrs.meetingId || state.view !== "done" || state.summaryToApply !== null) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        try {
          const next = await meetingApi.summaryPeek(attrs.meetingId);
          const making = next.summary_status === "pending" || next.summary_status === "running";
          if (live) setRemote(making ? next.summary_version : null);
          if (live && (making || next.summary_version !== shownVersion)) reread();
        } catch {
          // asked again next time
        }
      }
      if (live) timer = setTimeout(() => void tick(), OTHER_WINDOW_POLL_MS);
    };
    timer = setTimeout(() => void tick(), OTHER_WINDOW_POLL_MS);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [attrs.meetingId, shownVersion, state.view, state.summaryToApply, reread]);

  const notes: ReactNode[] = [];
  if (unlinked && !attrs.meetingId) {
    const when = unlinked.started_at ? new Date(unlinked.started_at).toLocaleString() : "";
    notes.push(
      <div key="relink" className="mr-meeting__note mr-meeting__failure" data-testid="meeting-relink">
        <span>{t(K("relink.found"), { time: when })}</span>
        <span className="mr-meeting__failure-actions">
          <GlassButton size="compact" variant="secondary" data-testid="meeting-relink-action"
            onClick={() => onAttrs({ meetingId: unlinked.id, status: unlinked.status === "done" ? "done" : unlinked.status === "failed" ? "failed" : "processing" })}>
            {t(K("relink.action"))}
          </GlassButton>
        </span>
      </div>,
    );
  }
  
  // marked it failed, else the code a request was refused with
  // A start this window could not make for want of a microphone is said as that: its recording, ended at once with
  
  const microphoneRefused = error === "microphone_denied" || error === "microphone_unavailable";
  // (while a new recording is being made in its place -- an upload after a refused microphone -- the failed one's
  
  const failureCode = state.view === "failed" && !microphoneRefused && !busy ? (recording?.error_code ?? error ?? "unknown") : error;
  if (failureCode && !ERRORS.has(failureCode)) {
    notes.push(
      <MeetingFailure
        key="failure"
        t={t}
        code={failureCode}
        editable={editable}
        canRetry={editable && state.view === "failed" && !!recording?.audio_available && !busy}
        onRetry={async () => {
          if (!recording) return;
          setError(null);
          setBusy(true);
          try {
            setRecording(await meetingApi.retry(recording.id));
            onTab("transcript");
          } catch (failure) {
            setError(meetingErrorCode(failure));
          } finally {
            setBusy(false);
          }
        }}
      />,
    );
  } else if (error) notes.push(<div key="error" className="mr-meeting__note mr-meeting__note--error" role="alert" data-testid="meeting-error">{t(K(ERRORS.has(error) ? `error.${error}` : "error.generic"))}</div>);
  if (claimed !== null) notes.push(<div key="claimed" className="mr-meeting__note" role="status" data-testid="meeting-actions-claimed">{t(K("claimActions.done"), { count: claimed })}</div>);
  if (recorder?.limited) notes.push(<div key="limit" className="mr-meeting__note mr-meeting__note--warn">{t(K("limit.reached"))}</div>);
  if (state.recordingHere && recorder && (recorder.systemAudio === "unavailable" || recorder.systemAudio === "denied") && recording?.capture === "mic_system") {
    notes.push(<div key="system" className="mr-meeting__note mr-meeting__note--warn" data-testid="meeting-system-audio-note">{t(K(recorder.systemAudio === "denied" ? "capture.systemDenied" : "capture.systemUnavailable"))}</div>);
  }
  // macOS answers a refused "System Audio Recording" with a silent stream: say so after a while of nothing
  if (state.recordingHere && recorder?.systemAudio === "on" && !recorder.systemHeard && recorder.elapsedMs > 45_000) {
    notes.push(<div key="silent" className="mr-meeting__note mr-meeting__note--warn" data-testid="meeting-system-audio-silent">{t(K("capture.systemSilent"))}</div>);
  }
  if (state.recordingHere && recorder?.link === "offline") notes.push(<div key="offline" className="mr-meeting__note mr-meeting__note--warn">{t(K("error.liveUnavailable"))}</div>);
  if (tab === "summary" && recording && state.view === "done") {
    if (recording.summary_status === "too_short") {
      
      notes.push(
        <div key="short" className="mr-meeting__note mr-meeting__note--action" data-testid="meeting-summary-too-short">
          <span>{t(K(recording.summary_error === "nothing_said" ? "summary.nothingSaid" : "summary.tooShort"))}</span>
          {state.canRetrySummary ? (
            <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => void remake((MEETING_TEMPLATES as readonly string[]).includes(recording.template) && recording.template !== "custom" ? (recording.template as MeetingTemplate) : "auto")} data-testid="meeting-make-summary">
              {t(K("action.makeSummary"))}
            </button>
          ) : null}
        </div>,
      );
    }
    else if (recording.summary_status === "failed") notes.push(<div key="failed" className="mr-meeting__note mr-meeting__note--error">{t(K("summary.failed"))}</div>);
    
    else if (recording.summary_status === "done" && recording.summary?.partial) notes.push(<div key="partial" className="mr-meeting__note mr-meeting__note--warn" data-testid="meeting-summary-partial">{t(K("summary.partial"))}</div>);
  }
  // (once the draft shows what is being written, the status beside the title says the rest)
  if (tab === "summary" && !(draftShown && draft.summary) && (state.view === "summarizing" || (state.view === "done" && state.summaryToApply))) notes.push(<div key="writing" className="mr-meeting__note" data-testid="meeting-summary-writing"><span className="mr-meeting__spinner" />{t(K("summary.writing"))}</div>);
  if (tab === "summary" && !hasSummary && (state.view === "idle" || state.live || state.view === "transcribing")) notes.push(<div key="pending" className="mr-meeting__note">{t(K("summary.pending"))}</div>);


  const mode = props.mode;
  const meeting = props.meeting;
  const meetingTitle = mode === "inline" ? attrs.title : meeting?.title ?? attrs.title;
  const titlePlaceholder = recording?.event?.title || meeting?.event?.title || t(K("title.new"));
  const pageHref = () => (pageId && props.notebookId
    ? `${window.location.origin}${localizedAppHref(`/app/notebooks/${encodeURIComponent(props.notebookId)}?openPage=${encodeURIComponent(pageId)}`)}`
    : window.location.href);
  const setTitle = (title: string) => {
    if (mode !== "inline") void props.onMeetingPatch({ title }).catch(() => setError("generic"));
    // the block keeps the name too (an export, a reader of an older build)
    props.onUserAttrs({ title });
  };
  const templateNow = ((MEETING_TEMPLATES as readonly string[]).includes(recording?.template ?? "") ? recording?.template : attrs.template || "auto") as MeetingTemplate;
  const chooseTemplate = (name: MeetingTemplate) => {
    // a summary there already is made again in the new format; before the meeting, it is the format the summary takes
    if (state.canRetrySummary) void remake(name);
    else if (name !== "custom") props.onUserAttrs({ template: name });
  };
  const consentLine = settings?.require_consent ? t(K("consent.required")) : t(K("consent.footer"));
  const consentMessage = settings?.consent_message?.trim() || t(K("consent.defaultMessage"));
  const speak = () => void speakConsent(consentMessage, language || props.locale);
  const [autoplay, setAutoplay] = useState(consentAutoplay);
  
  const [askDelete, setAskDelete] = useState(false);
  const [askDeleteMedia, setAskDeleteMedia] = useState(false);
  const inlineEvent = mode === "inline" ? readEventLink(attrs.event) : null;
  const linkedEvent = mode === "inline" ? (inlineEvent ? { id: inlineEvent.id } : null) : meeting?.event ? { id: "linked" } : null;
  const linkedEventTitle = mode === "inline" ? (inlineEvent ? inlineEvent.title : null) : meeting?.event ? meeting.event.title : null;
  const pickEvent = props.onEvent && editable
    ? (anchor: HTMLElement) => void openEventPicker(anchor, t, props.locale, linkedEvent, (picked) => props.onEvent?.(picked))
    : undefined;
  const [copied, setCopied] = useState(false);
  const copyTab = () => {
    const text = tab === "transcript"
      ? (recording?.segments ?? []).map((segment) => segment.text).join("\n")
      : props.partText(tab === "summary" ? "summary" : "notes");
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }, () => undefined);
  };
  const settingsMenu = (anchor: HTMLElement) => meetingMenu(anchor, t, {
    editable,
    canUpload: editable && state.canStart && !!pageId && !busy,
    onUpload: () => fileInput.current?.click(),
    languages,
    language,
    onLanguage: setLanguage,
    templates: MEETING_TEMPLATES.map((name) => ({ id: name, label: t(K(`template.${name}`)) })),
    template: templateNow,
    onTemplate: (name) => chooseTemplate(name as MeetingTemplate),
    consentMessage,
    onDelete: () => (linkedEventTitle !== null ? setAskDelete(true) : props.onDelete(false)),
    onLinkEvent: pickEvent ? () => pickEvent(anchor) : undefined,
    autoplay,
    onTranslate: editable && hasSummary && state.view === "done" && pageId && props.notebookId
      ? (language) => askAiQuestion(props.notebookId as string, t(K("translatePrompt"), { title: meetingTitle || titlePlaceholder, link: pageHref(), language: language.label }), { open: true, send: true })
      : undefined,
    onClaimActions: editable && hasSummary && state.view === "done" && recording
      ? () => void meetingApi.claimActions(recording.id).then((answer) => setClaimed(answer.count), (failure) => setError(meetingErrorCode(failure)))
      : undefined,
    onDeleteMedia: editable && recording?.is_recorder && (state.view === "done" || state.view === "failed") && (recording.audio_available || recording.segment_count > 0)
      ? () => setAskDeleteMedia(true)
      : undefined,
    onAutoplay: (on) => {
      setConsentAutoplay(on);
      setAutoplay(on);
    },
  });

  return (
    <>
      <div className="mr-meeting__head" data-mode={mode}>
        <MeetingTitleIcon t={t} onPick={pickEvent} />
        <Title value={meetingTitle} placeholder={titlePlaceholder} editable={editable} onChange={setTitle} />
        {inlineEvent ? (
          <span className="mr-meeting__event" data-testid="meeting-event" title={inlineEvent.title}>{inlineEvent.title}</span>
        ) : mode === "embedded" && meeting?.event ? (
          <span className="mr-meeting__event" data-testid="meeting-event" title={meeting.event.title}>{meeting.event.title}</span>
        ) : null}
        {statusLine}
        {props.onSchedule && mode !== "page" ? (
          <>
            <MeetingWhen t={t} locale={props.locale} editable={editable && (mode === "inline" || !!meeting?.can_edit)}
              start={mode === "inline" ? (inlineEvent?.allDay ? inlineEvent.start ?? "" : wallTime(inlineEvent?.start)) : meeting?.date ?? ""}
              end={mode === "inline" ? (inlineEvent?.allDay ? inlineEvent.end ?? "" : wallTime(inlineEvent?.end)) : wallTime(meeting?.event?.end_at)}
              allDay={mode === "inline" ? !!inlineEvent?.allDay : !!meeting?.event?.all_day}
              onChange={(start, end, allDay) => props.onSchedule?.({ start, end, allDay })} />
            <MeetingPeople t={t} notebookId={props.notebookId ?? null} editable={editable && (mode === "inline" || !!meeting?.can_edit)}
              people={mode === "inline"
                ? [...(inlineEvent?.people ?? (inlineEvent?.attendees ?? []).map((name) => ({ name }))), ...(inlineEvent?.guests ?? [])]
                : meetingPeopleOf(meeting)}
              onChange={(people) => props.onSchedule?.({ people })} />
          </>
        ) : null}
        {!props.onSchedule && mode === "embedded" && meeting ? (
          <Attendees t={t} value={meeting.attendees} editable={editable && meeting.can_edit} onChange={(attendees) => void props.onMeetingPatch({ attendees }).catch(() => setError("generic"))} />
        ) : null}
      </div>
      {mode === "page" ? (
        
        <MeetingProperties t={t} locale={props.locale} meeting={meeting} editable={editable && !!meeting?.can_edit} onPatch={props.onMeetingPatch}
          onPickEvent={pickEvent} onRefile={props.onRefile} onSchedule={props.onSchedule} />
      ) : null}
      {choosing && editable ? (
        <ConsentChoice t={t} onPick={(autoplay) => {
          setConsentAutoplay(autoplay);
          setAutoplay(autoplay);
          setChoosing(false);
          void startNow();
        }} onCancel={() => setChoosing(false)} />
      ) : null}
      {consentOpen && editable ? (
        <Consent t={t} settings={settings} busy={busy} language={MEETING_STARTS_AT_ONCE ? language : null} onCancel={() => setConsentOpen(false)} onStart={(input) => void begin(input)} />
      ) : null}
      {notes}
      <div className="mr-meeting__tabs">
        { }
        <SlidingSegmentedControl
          value={tab}
          semantic="tabs"
          size="compact"
          ariaLabel={t(K("tab.label"))}
          className="mr-meeting__segments"
          testId="meeting-tabs"
          onChange={(name) => onTab(name)}
          // The control's type asks for two or more segments; the notes-only block passes one (it renders fine).
          options={[
            ...(hasSummary || state.view === "summarizing" || state.view === "done" ? [{ value: "summary" as const, label: t(K("tab.summary")), icon: <Sparkles size={14} />, testId: "meeting-tab-summary" }] : []),
            { value: "notes" as const, label: t(K("tab.notes")), icon: <NotebookPen size={14} />, testId: "meeting-tab-notes" },
            ...(attrs.meetingId ? [{ value: "transcript" as const, label: t(K("tab.transcript")), icon: <ScrollText size={14} />, testId: "meeting-tab-transcript" }] : []),
          ] as unknown as readonly [SlidingSegmentOption<MeetingTab>, SlidingSegmentOption<MeetingTab>, ...SlidingSegmentOption<MeetingTab>[]]}
        />
        <span className="mr-meeting__tabs-spacer" />
        {props.canOpenPage ? (
          <button type="button" className="mr-meeting__icon-btn" title={t(K("action.openPage"))} aria-label={t(K("action.openPage"))} onClick={props.onOpenPage} data-testid="meeting-open-page">
            <Expand size={15} aria-hidden="true" />
          </button>
        ) : null}
        <MeetingSettingsButton t={t} open={settingsMenu} />
        {editable && (inlineEvent || meeting?.event) && state.canStart && !attrs.meetingId && pageId && props.insertAgenda ? (
          // before the meeting, the block offers the agenda drafted by AI -- asked only when pressed, from what the
          // page holds (the event, its description, the carried-over to-dos); it appears in the notes at once, with no
          
          <GlassButton size="compact" variant="secondary" data-testid="meeting-draft-agenda" disabled={drafting} aria-busy={drafting || undefined}
            onClick={() => void draftAgenda()}>
            <WandSparkles size={14} aria-hidden="true" />
            {drafting ? t(K("action.draftingAgenda")) : t(K("action.draftAgenda"))}
          </GlassButton>
        ) : null}
        {editable ? controls : null}
        <input
          ref={fileInput}
          type="file"
          hidden
          accept={MEETING_UPLOAD_ACCEPT}
          data-testid="meeting-upload-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void upload(file);
          }}
        />
      </div>
      {tab !== "notes" && state.view === "done" && recording?.audio_url ? (
        
        // the transcript); a transcript line's time plays from there
        <MeetingAudio key={recording.id} t={t} meetingId={recording.id} url={recording.audio_url} />
      ) : null}
      {tab === "summary" && state.view === "done" && hasSummary && pageId ? (
        <ShareSummary t={t} title={meetingTitle || titlePlaceholder} pageHref={pageHref} text={() => props.partText("summary")}
          to={(recording?.event?.attendees ?? []).map((person) => person.email).filter(Boolean)}
          page={props.notebookId ? { notebookId: props.notebookId, pageId } : null} />
      ) : null}
      {tab === "summary" && draftShown && draft.summary ? (
        <SummaryDraft t={t} summary={draft.summary} failed={draftFailed} canRetry={state.canRetrySummary} onRetry={() => void remake(templateNow)} />
      ) : null}
      {createPortal(
        <Transcript
          t={t}
          recording={recording}
          recorder={recorder}
          view={state.view}
          editable={editable}
          highlight={props.highlight}
          active={tab === "transcript"}
          locale={props.locale}
          onRetranscribe={async () => {
            if (!recording) return;
            setError(null);
            try {
              setRecording(await meetingApi.retranscribe(recording.id));
            } catch (failure) {
              setError(meetingErrorCode(failure));
              reread(); // refused: the transcript there stands, and says why
            }
          }}
          onRename={async (speaker, value) => {
            if (!recording) return;
            
            const before = recording;
            const speakers = { ...recording.speakers };
            if (value && value.name.trim()) speakers[speaker] = { name: value.name.trim(), ...(value.user_id ? { user_id: value.user_id } : {}) };
            else delete speakers[speaker];
            setRecording({ ...recording, speakers, segments_from: 0 });
            try {
              setRecording({ ...(await meetingApi.speakers(recording.id, { [speaker]: value })), segments_from: 0 });
            } catch (failure) {
              setRecording({ ...before, segments_from: 0 });
              setError(meetingErrorCode(failure));
            }
          }}
        />,
        props.transcriptHost,
      )}
      {createPortal(
        <div className="mr-meeting__foot" data-testid="meeting-footer">
          <span className="mr-meeting__format">
            <span>{t(K("format.label"))}</span>
            <Select
              className="mr-meeting__select mr-meeting__select--bare"
              aria-label={t(K("template.label"))}
              value={templateNow}
              disabled={!editable}
              onChange={(event) => chooseTemplate(event.target.value as MeetingTemplate)}
              data-testid="meeting-template"
            >
              {MEETING_TEMPLATES.map((name) => (
                <option key={name} value={name}>{t(K(`template.${name}`))}</option>
              ))}
            </Select>
            {state.canRetrySummary ? (
              <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => void remake(templateNow)} data-testid="meeting-regenerate">
                {t(K("action.regenerate"))}
              </button>
            ) : null}
          </span>
          <span className="mr-meeting__consent-line" data-testid="meeting-consent-line">{consentLine}</span>
          <span className="mr-meeting__foot-tools">
            {editable && hasSummary && state.view === "done" && pageId && props.notebookId ? (
              
              // decisions and action items, as an editable draft at the end of the page -- asked only when pressed
              <GlassButton size="compact" variant="secondary" data-testid="meeting-draft-recap"
                onClick={() => askAiQuestion(props.notebookId as string, t(K("draftRecapPrompt"), { title: meetingTitle || titlePlaceholder, link: pageHref() }), { open: true, send: true })}>
                <WandSparkles size={14} aria-hidden="true" />
                {t(K("action.draftRecap"))}
              </GlassButton>
            ) : null}
            <button type="button" className="mr-meeting__icon-btn" title={t(K("consent.speak"))} aria-label={t(K("consent.speak"))} onClick={speak} data-testid="meeting-speak-consent">
              <Volume2 size={15} aria-hidden="true" />
            </button>
            <button type="button" className="mr-meeting__icon-btn" title={copied ? t(K("action.copied")) : t(K("action.copy"))} aria-label={t(K("action.copy"))} onClick={copyTab} data-testid="meeting-copy">
              <Copy size={15} aria-hidden="true" />
            </button>
          </span>
        </div>,
        props.footerHost,
      )}
      {askDeleteMedia ? <ConfirmDialog
        open={askDeleteMedia}
        title={t(K("deleteMedia.title"))}
        body={t(K("deleteMedia.body"))}
        confirmLabel={t(K("deleteMedia.confirm"))}
        confirmVariant="destructive"
        onConfirm={() => {
          setAskDeleteMedia(false);
          if (!recording) return;
          void meetingApi.deleteMedia(recording.id).then((next) => setRecording({ ...next, segments_from: 0 }), (failure) => setError(meetingErrorCode(failure)));
        }}
        onCancel={() => setAskDeleteMedia(false)}
        controlId="meeting-delete-media"
      /> : null}
      {askDelete ? <ConfirmDialog
        open={askDelete}
        title={t(K("delete.title"))}
        body={t(K("delete.body"), { event: linkedEventTitle || "—" })}
        confirmLabel={t(K("delete.keep"))}
        secondaryAction={{ label: t(K("delete.withEvent")), onClick: () => { setAskDelete(false); props.onDelete(true); }, testId: "meeting-delete-with-event" }}
        onConfirm={() => { setAskDelete(false); props.onDelete(false); }}
        onCancel={() => setAskDelete(false)}
        controlId="meeting-delete"
      /> : null}
    </>
  );
}

/** The attendees beside the title of an embedded meeting: their names, "+" to add (the row's cell). */
function Attendees({ t, value, editable, onChange }: { t: Translate; value: string; editable: boolean; onChange(value: string): void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const names = value.split(",").map((name) => name.trim()).filter(Boolean);
  if (editing) {
    return (
      <input
        className="mr-meeting__attendees-input"
        autoFocus
        value={draft}
        placeholder={t(K("properties.attendeesPlaceholder"))}
        maxLength={2000}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft.trim() !== value) onChange(draft.trim());
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          if (event.key === "Escape") { setDraft(value); setEditing(false); }
        }}
        data-testid="meeting-attendees-input"
      />
    );
  }
  return (
    <button type="button" className="mr-meeting__attendees" disabled={!editable} title={names.join(", ") || t(K("properties.attendees"))}
      onClick={() => { setDraft(value); setEditing(true); }} data-testid="meeting-attendees">
      {names.slice(0, 3).map((name) => <span key={name} className="mr-meeting__avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>)}
      {names.length > 3 ? <span className="mr-meeting__avatar mr-meeting__avatar--more" aria-hidden="true">+{names.length - 3}</span> : null}
      <UserPlus size={15} aria-hidden="true" />
      <span className="mr-meeting__sr">{t(K("properties.attendees"))}</span>
    </button>
  );
}

function Title({ value, placeholder, editable, onChange }: { value: string; placeholder: string; editable: boolean; onChange(value: string): void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <input
        className="mr-meeting__title"
        autoFocus
        value={draft}
        placeholder={placeholder}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft.trim() !== value) onChange(draft.trim());
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          if (event.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        data-testid="meeting-title-input"
      />
    );
  }
  return (
    <button
      type="button"
      className="mr-meeting__title"
      disabled={!editable}
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      data-testid="meeting-title"
    >
      {value || placeholder}
    </button>
  );
}

/**
 * The consent step: only when the workspace requires the acknowledgment (MEETING_STARTS_AT_ONCE); its language is the
 * one chosen beside Start (`language`), not asked again here.
 */
export const MEETING_SEEK_EVENT = "mr-meeting-seek";

/** The recording, fetched when first played (the reader's own rights), seekable; a transcript time plays from there. */
function MeetingAudio({ t, meetingId, url }: { t: Translate; meetingId: string; url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const loading = useRef<Promise<string | null> | null>(null);
  const load = useCallback(() => {
    if (!loading.current) {
      loading.current = apiFetchRaw(url)
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          const made = URL.createObjectURL(await response.blob());
          setSrc(made);
          return made;
        })
        .catch(() => {
          setFailed(true);
          loading.current = null;
          return null;
        });
    }
    return loading.current;
  }, [url]);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  const playFrom = useCallback(async (ms: number | null) => {
    if (!(await load())) return;
    // (the element is drawn with its source on the next frame)
    requestAnimationFrame(() => {
      const element = audio.current;
      if (!element) return;
      if (ms !== null) element.currentTime = Math.max(0, ms / 1000);
      void element.play().catch(() => undefined);
    });
  }, [load]);
  useEffect(() => {
    const onSeek = (event: Event) => {
      const detail = (event as CustomEvent<{ meetingId: string; ms: number }>).detail;
      if (detail?.meetingId === meetingId) void playFrom(detail.ms);
    };
    window.addEventListener(MEETING_SEEK_EVENT, onSeek);
    return () => window.removeEventListener(MEETING_SEEK_EVENT, onSeek);
  }, [meetingId, playFrom]);
  return (
    <div className="mr-meeting__audio" data-testid="meeting-audio">
      {src ? (
        <audio ref={audio} src={src} controls preload="auto" aria-label={t(K("audio.label"))} data-testid="meeting-audio-player" />
      ) : (
        <button type="button" className="mr-meeting__btn" onClick={() => void playFrom(null)} disabled={failed} data-testid="meeting-audio-play">
          <Play size={14} aria-hidden="true" />
          {t(K("audio.label"))}
        </button>
      )}
    </div>
  );
}




function ShareSummary({ t, title, pageHref, text, to, page }: { t: Translate; title: string; pageHref(): string; text(): string; to: readonly string[]; page: { notebookId: string; pageId: string } | null }) {
  const [copied, setCopied] = useState(false);
  const mail = (link = pageHref()) => {
    // (a mailto address is kept short: some mail apps refuse a long one)
    const body = `${text().slice(0, 1600)}\n\n${link}`;
    // addressed to the meeting's attendees; the person's own mail app shows it to them to send (nothing is sent here)
    window.location.href = `mailto:${to.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  };
  return (
    <>
    {page ? <PublicMinutesAsk t={t} page={page} attendees={to.length} onMail={mail} /> : null}
    <div className="mr-meeting__share" data-testid="meeting-share">
      <span>{t(K("share.label"))}</span>
      <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" data-testid="meeting-share-link"
        onClick={() => void navigator.clipboard?.writeText(pageHref()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined)}>
        <Link size={14} aria-hidden="true" />
        {copied ? t(K("share.linkCopied")) : t(K("share.copyLink"))}
      </button>
      <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => mail()} data-testid="meeting-share-email">
        <Mail size={14} aria-hidden="true" />
        {t(K("share.email"))}
      </button>
    </div>
    </>
  );
}

const ASK_DISMISSED = "mr-meeting-share-ask:";

/** The minutes' public link: asked for once after the meeting, then shown with copy and stop. */
function PublicMinutesAsk({ t, page, attendees, onMail }: { t: Translate; page: { notebookId: string; pageId: string }; attendees: number; onMail(link: string): void }) {
  const [state, setState] = useState<"checking" | "ask" | "busy" | "dismissed" | "shared">("checking");
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const translate = (key: string) => t(key);
  useEffect(() => {
    let live = true;
    void publishState(page).then(
      (answer) => {
        if (!live) return;
        const link = answer.published ? publishedLink(answer) : null;
        if (link) {
          setUrl(link);
          setState("shared");
          return;
        }
        let dismissed = false;
        try {
          dismissed = window.localStorage.getItem(ASK_DISMISSED + page.pageId) === "1";
        } catch {
          // asked again next time
        }
        setState(dismissed ? "dismissed" : "ask");
      },
      () => live && setState("dismissed"),
    );
    return () => {
      live = false;
    };
    // the page is named by its two ids (a new object each render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.notebookId, page.pageId]);
  const dismiss = () => {
    try {
      window.localStorage.setItem(ASK_DISMISSED + page.pageId, "1");
    } catch {
      // asked again next time
    }
    setState("dismissed");
  };
  const publish = async (send: boolean) => {
    setState("busy");
    const made = await publishWithToast(page, translate);
    const answer = made ? await publishState(page).catch(() => null) : null;
    const link = answer ? publishedLink(answer) : null;
    if (!link) {
      setState("ask");
      return;
    }
    setUrl(link);
    setState("shared");
    if (send) onMail(link);
  };
  const stop = async () => {
    if (await unpublishWithToast(page, translate)) {
      setUrl(null);
      dismiss();
    }
  };
  if (state === "checking" || state === "dismissed") return null;
  if (state === "shared" && url) {
    return (
      <div className="mr-meeting__share mr-meeting__share--public" data-testid="meeting-public-link">
        <span>{t(K("share.publicLink"))}</span>
        <a className="mr-meeting__share-url" href={url} target="_blank" rel="noreferrer" title={url}>{url.replace(/^https?:\/\//u, "")}</a>
        <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet"
          onClick={() => void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined)}>
          <Copy size={14} aria-hidden="true" />
          {copied ? t("mrnoteWorkspace.answerShare.copied") : t("mrnoteWorkspace.answerShare.copy")}
        </button>
        {attendees ? (
          <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => onMail(url)}>
            <Mail size={14} aria-hidden="true" />
            {t(K("share.askSend"))}
          </button>
        ) : null}
        <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => void stop()}>
          {t("mrnoteWorkspace.publish.unpublish")}
        </button>
      </div>
    );
  }
  return (
    <div className="mr-meeting__share mr-meeting__share--ask" data-testid="meeting-public-ask">
      <Link size={14} aria-hidden="true" />
      <span>{t(K(attendees ? "share.ask" : "share.askNoPeople"))}</span>
      {attendees ? (
        <button type="button" className="mr-meeting__btn" disabled={state === "busy"} onClick={() => void publish(true)} data-testid="meeting-public-ask-send">
          <Mail size={14} aria-hidden="true" />
          {t(K("share.askSend"))}
        </button>
      ) : null}
      <button type="button" className={`mr-meeting__btn${attendees ? " mr-meeting__btn--quiet" : ""}`} disabled={state === "busy"} onClick={() => void publish(false)} data-testid="meeting-public-ask-link">
        {t(K("share.askLinkOnly"))}
      </button>
      <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={dismiss}>
        {t(K("share.askLater"))}
      </button>
    </div>
  );
}

 
function ConsentChoice({ t, onPick, onCancel }: { t: Translate; onPick(autoplay: boolean): void; onCancel(): void }) {
  return (
    <div className="mr-meeting__consent mr-meeting__choice" data-testid="meeting-consent-choice" role="group" aria-label={t(K("consent.title"))}>
      <div className="mr-meeting__consent-title">{t(K("consent.title"))}</div>
      <div className="mr-meeting__choice-options">
        <button type="button" className="mr-meeting__choice-option" onClick={() => onPick(false)} data-testid="meeting-consent-choice-self">
          <strong>{t(K("consent.confirm"))}</strong>
          <span>{t(K("consent.body"))}</span>
        </button>
        <button type="button" className="mr-meeting__choice-option" onClick={() => onPick(true)} data-testid="meeting-consent-choice-autoplay">
          <strong>{t(K("consent.autoplay"))}</strong>
          <span>{t(K("consent.autoplayHint"))}</span>
        </button>
      </div>
      <div className="mr-meeting__row">
        <button type="button" className="mr-meeting__btn" onClick={onCancel}>{t(K("action.cancel"))}</button>
      </div>
    </div>
  );
}

function Consent({ t, settings, busy, language: chosen, onCancel, onStart }: { t: Translate; settings: MeetingSettings | null; busy: boolean; language: string | null; onCancel(): void; onStart(input: { consent: boolean; system: boolean; language: string }): void }) {
  const offered = systemAudioOffered();
  const [confirmed, setConfirmed] = useState(false);
  const [system, setSystem] = useState(offered);
  const [ownLanguage, setLanguage] = useState("");
  const language = chosen ?? ownLanguage;
  const [copied, setCopied] = useState(false);
  const message = settings?.consent_message?.trim() || t(K("consent.defaultMessage"));
  const required = !!settings?.require_consent;
  const languages = useMeetingLanguages(t);
  return (
    <div className="mr-meeting__consent" data-testid="meeting-consent">
      <div className="mr-meeting__consent-title">{t(K("consent.title"))}</div>
      <div>{t(K("consent.body"))}</div>
      <div className="mr-meeting__consent-message" data-testid="meeting-consent-message">{message}</div>
      <div className="mr-meeting__row">
        <button
          type="button"
          className="mr-meeting__btn"
          onClick={() => {
            void navigator.clipboard?.writeText(message).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
          data-testid="meeting-consent-copy"
        >
          {copied ? t(K("action.copied")) : t(K("action.copyConsent"))}
        </button>
      </div>
      <label className="mr-meeting__check">
        <Checkbox checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} data-testid="meeting-consent-confirm" />
        {t(K("consent.confirm"))}
      </label>
      {required ? <div className="mr-meeting__note mr-meeting__note--warn">{t(K("consent.required"))}</div> : null}
      {offered ? (
        <label className="mr-meeting__check">
          <Checkbox checked={system} onChange={(event) => setSystem(event.target.checked)} data-testid="meeting-system-audio" />
          {t(K("capture.system"))}
        </label>
      ) : (
        <div className="mr-meeting__note mr-meeting__note--warn" data-testid="meeting-browser-warning">{t(K("capture.browserWarning"))}</div>
      )}
      <div className="mr-meeting__row" hidden={chosen !== null}>
        <label className="mr-meeting__check">
          {t(K("language.label"))}
          <Select className="mr-meeting__select" value={language} onChange={(event) => setLanguage(event.target.value)} data-testid="meeting-language">
            {languages.map((entry) => (
              <option key={entry.code} value={entry.code}>{entry.label}</option>
            ))}
          </Select>
        </label>
      </div>
      <div className="mr-meeting__note">{t(K("consent.privacy"))}</div>
      <div className="mr-meeting__row">
        <button
          type="button"
          className="mr-meeting__btn mr-meeting__btn--primary"
          disabled={busy || (required && !confirmed)}
          onClick={() => onStart({ consent: confirmed, system: offered && system, language })}
          data-testid="meeting-consent-start"
        >
          <MicIcon />
          {t(K("action.begin"))}
        </button>
        <button type="button" className="mr-meeting__btn" onClick={onCancel}>{t(K("action.cancel"))}</button>
      </div>
    </div>
  );
}

interface Turn {
  speaker: string | null;
  start: number;
  indexes: number[];
  text: string;
}

function turnsOf(segments: readonly TranscriptSegment[]): Turn[] {
  const turns: Turn[] = [];
  for (const segment of segments) {
    const text = segment.text.trim();
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && segment.speaker !== null && last.speaker === segment.speaker) {
      last.text += ` ${text}`;
      last.indexes.push(segment.index);
      continue;
    }
    turns.push({ speaker: segment.speaker, start: segment.start_ms, indexes: [segment.index], text });
  }
  return turns;
}

function Transcript(props: {
  t: Translate;
  recording: MeetingRecording | null;
  recorder: RecorderSnapshot | null;
  view: string;
  editable: boolean;
  highlight: readonly number[];
  active: boolean;
  locale: string;
  onRetranscribe(): Promise<void>;
  onRename(speaker: string, value: { name: string; user_id?: string } | null): Promise<void>;
}) {
  const { t, recording, recorder } = props;
  const segments = recorder && recorder.phase !== "finished" ? recorder.segments : recording?.segments ?? [];
  const partial = recorder && (recorder.phase === "recording" || recorder.phase === "paused") ? recorder.partial : "";
  const turns = useMemo(() => turnsOf(segments), [segments]);
  const [renaming, setRenaming] = useState<{ speaker: string; top: number; left: number } | null>(null);
  const host = useRef<HTMLDivElement | null>(null);
  const word = t(K("transcript.speaker"));
  const atEnd = useRef(true);

  // while the meeting is said, the transcript is a box that follows its newest line; else it opens out in the page
  const following = recorder?.phase === "recording" || recorder?.phase === "paused" || recording?.status === "recording";
  useEffect(() => {
    host.current?.parentElement?.toggleAttribute("data-following", following);
  }, [following]);
  useEffect(() => {
    const element = host.current?.parentElement;
    if (!element || !props.active) return;
    if (props.highlight.length) {
      const target = element.querySelector<HTMLElement>(".mr-meeting__turn.is-cited");
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    } else if (atEnd.current && (recorder?.phase === "recording" || recording?.status === "recording")) {
      element.scrollTop = element.scrollHeight;
    }
  }, [props.active, props.highlight, turns.length, partial, recorder?.phase, recording?.status]);

  // follows the newest line while the reader is at the end (scrolled up to read, it stays put)
  useEffect(() => {
    const element = host.current?.parentElement;
    if (!element) return undefined;
    const onScroll = () => {
      atEnd.current = element.scrollTop + element.clientHeight >= element.scrollHeight - 24;
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, []);

  const empty = !turns.length && !partial;
  
  const gaps = props.view === "done" && recording && !(recorder && recorder.phase !== "finished") ? recording.coverage_gaps ?? [] : [];
  const gapRow = (gap: { start_ms: number; end_ms: number }) => (
    <div key={`gap-${gap.start_ms}`} className="mr-meeting__gap" data-testid="meeting-transcript-gap">
      {t(K("transcript.gap"), { from: clockOf(gap.start_ms), to: clockOf(gap.end_ms) })}
    </div>
  );
  
  // 说话人 2 where the summary said 刘总)
  const guesses = props.editable && recording && props.view === "done"
    ? (recording.summary?.speakers ?? []).flatMap((guess) => {
        const number = Number(/(\d+)$/u.exec(guess.label)?.[1]);
        const key = Number.isInteger(number) && number >= 1 ? String(number - 1) : null;
        const unnamed = key !== null && !recording.speakers[key]?.name && recording.segments.some((segment) => segment.speaker === key);
        return !guess.sure && unnamed ? [{ key: key!, label: speakerName(recording, key, word), name: guess.name }] : [];
      })
    : [];
  const keptUntil = props.view === "done" && recording?.can_retranscribe && recording.audio_delete_after ? new Date(recording.audio_delete_after) : null;
  return (
    <div ref={host} data-testid="meeting-transcript">
      {keptUntil && props.editable ? (
        <div className="mr-meeting__note mr-meeting__note--action" data-testid="meeting-audio-kept">
          <span>{t(K("transcript.keptUntil"), { time: keptUntil.toLocaleString(props.locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) })}</span>
          <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => void props.onRetranscribe()} data-testid="meeting-retranscribe">
            {t(K("action.retranscribe"))}
          </button>
        </div>
      ) : null}
      {guesses.map((guess) => (
        <div key={`guess-${guess.key}`} className="mr-meeting__note mr-meeting__note--action" data-testid="meeting-speaker-guess">
          <span>{t(K("transcript.speakerGuess"), { label: guess.label, name: guess.name })}</span>
          <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={() => void props.onRename(guess.key, { name: guess.name })}>
            {t(K("transcript.speakerGuessConfirm"), { name: guess.name })}
          </button>
        </div>
      ))}
      {props.view === "done" && recording?.error_code?.startsWith("retranscribe:") ? (
        <div className="mr-meeting__note mr-meeting__note--warn" data-testid="meeting-retranscribe-failed">{t(K("transcript.retranscribeFailed"))}</div>
      ) : null}
      {recording && recording.transcript_source === "live" && turns.length > 0 ? (
        <div className="mr-meeting__note" data-testid="meeting-transcript-live-note">
          {props.view === "done" && recording.error_code?.startsWith("batch:") ? t(K("transcript.noSpeakers")) : t(K("transcript.liveNote"))}
        </div>
      ) : null}
      {empty ? <div className="mr-meeting__empty">{props.view === "done" || props.view === "failed" ? t(K("transcript.emptyDone")) : t(K("transcript.empty"))}</div> : null}
      {turns.map((turn, at) => {
        const before = gaps.filter((gap) => gap.start_ms < turn.start && (at === 0 || gap.start_ms >= turns[at - 1].start));
        const name = recording && turn.speaker !== null ? speakerName(recording, turn.speaker, word) : "";
        const cited = turn.indexes.some((index) => props.highlight.includes(index));
        const row = (
          <div key={turn.indexes[0]} className={cited ? "mr-meeting__turn is-cited" : "mr-meeting__turn"} data-line={turn.indexes[0]} data-testid="meeting-transcript-turn">
            <div className="mr-meeting__turn-meta">
              {name ? (
                <button
                  type="button"
                  className="mr-meeting__speaker"
                  disabled={!props.editable}
                  title={props.editable ? t(K("transcript.rename")) : undefined}
                  onClick={(event) => {
                    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
                    const base = host.current?.getBoundingClientRect();
                    setRenaming({ speaker: turn.speaker as string, top: box.bottom - (base?.top ?? 0) + 4, left: box.left - (base?.left ?? 0) });
                  }}
                  data-testid="meeting-speaker"
                >
                  {name}
                </button>
              ) : null}
              {recording?.audio_url && props.view === "done" ? (
                <button type="button" className="mr-meeting__time" title={t(K("audio.label"))} data-testid="meeting-transcript-time"
                  onClick={() => window.dispatchEvent(new CustomEvent(MEETING_SEEK_EVENT, { detail: { meetingId: recording.id, ms: turn.start } }))}>
                  {clockOf(turn.start)}
                </button>
              ) : <span>{clockOf(turn.start)}</span>}
            </div>
            <div className="mr-meeting__turn-text">{turn.text}</div>
          </div>
        );
        return before.length ? [...before.map(gapRow), row] : row;
      })}
      {gaps.filter((gap) => !turns.length || gap.start_ms >= turns[turns.length - 1].start).map(gapRow)}
      {partial ? (
        <div className="mr-meeting__turn mr-meeting__turn--partial" data-testid="meeting-transcript-partial">
          <div className="mr-meeting__turn-meta" />
          <div className="mr-meeting__turn-text">{partial}</div>
        </div>
      ) : null}
      {renaming && recording ? (
        <Rename
          t={t}
          at={renaming}
          current={recording.speakers[renaming.speaker]?.name ?? ""}
          attendees={recording.event?.attendees ?? []}
          onClose={() => setRenaming(null)}
          onPick={async (value) => {
            setRenaming(null);
            await props.onRename(renaming.speaker, value);
          }}
        />
      ) : null}
    </div>
  );
}

function Rename(props: {
  t: Translate;
  at: { top: number; left: number };
  current: string;
  attendees: { user_id: string; name: string; email: string }[];
  onClose(): void;
  onPick(value: { name: string; user_id?: string } | null): void;
}) {
  const [name, setName] = useState(props.current);
  return (
    <div className="mr-meeting__rename" style={{ top: props.at.top, left: props.at.left }} role="dialog" aria-label={props.t(K("transcript.rename"))} data-testid="meeting-rename">
      <input
        autoFocus
        value={name}
        placeholder={props.t(K("transcript.renamePlaceholder"))}
        maxLength={80}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onPick(name.trim() ? { name: name.trim() } : null);
          if (event.key === "Escape") props.onClose();
        }}
        data-testid="meeting-rename-input"
      />
      {props.attendees.length ? <div className="mr-meeting__turn-meta">{props.t(K("transcript.attendees"))}</div> : null}
      {props.attendees.map((person) => (
        <button key={person.user_id} type="button" className="mr-meeting__rename-option" onClick={() => props.onPick({ name: person.name, user_id: person.user_id })}>
          {person.name}
        </button>
      ))}
      <div className="mr-meeting__row">
        <button type="button" className="mr-meeting__btn mr-meeting__btn--primary" onClick={() => props.onPick(name.trim() ? { name: name.trim() } : null)}>{props.t(K("action.save"))}</button>
        <button type="button" className="mr-meeting__btn" onClick={props.onClose}>{props.t(K("action.cancel"))}</button>
      </div>
    </div>
  );
}

/** The summary's draft, polled while it is being written (every reader of the page reads the same one). */
function useSummaryDraft(meetingId: string, wanted: boolean, streaming: boolean): { seq: number; state: MeetingSummaryDraft["state"]; summary: MeetingSummaryDraft["summary"] } {
  const [draft, setDraft] = useState<{ seq: number; state: MeetingSummaryDraft["state"]; summary: MeetingSummaryDraft["summary"] }>({ seq: 0, state: null, summary: null });
  const seq = useRef(0);
  useEffect(() => {
    if (!wanted || !meetingId) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    const read = async () => {
      try {
        const next = await meetingApi.summaryDraft(meetingId, seq.current, controller.signal);
        if (!live) return;
        // a finished summary drops its draft: what showed stays until the summary itself is in the page
        if (next.changed && next.summary) {
          seq.current = next.seq;
          setDraft({ seq: next.seq, state: next.state, summary: next.summary });
        } else if (next.changed && next.state) {
          setDraft((held) => ({ ...held, state: next.state }));
        }
      } catch {
        // not read this time: the next turn tries again
      }
      if (live && streaming) timer = setTimeout(() => void read(), DRAFT_POLL_MS);
    };
    void read();
    return () => {
      live = false;
      controller.abort();
      if (timer) clearTimeout(timer);
      seq.current = 0; // read whole again next time (a new run counts from 1)
    };
  }, [meetingId, wanted, streaming]);
  // a new run starts its draft again (its own seq from 1): what showed of the last one is replaced on its first read
  return wanted ? draft : NO_DRAFT;
}

const NO_DRAFT = { seq: 0, state: null, summary: null } as const;

const DRAFT_POLL_MS = 800;
const OTHER_WINDOW_POLL_MS = 3_000;

/** The summary as it arrives: the overview, then each section's title and points in the order written, each
 * point's citations pressable as soon as it shows (they open the transcript there, as the summary's do). Not part
 * of the page: the finished summary is written into the page in one step. */
function SummaryDraft(props: { t: Translate; summary: NonNullable<MeetingSummaryDraft["summary"]>; failed: boolean; canRetry: boolean; onRetry(): void }) {
  const { t, summary } = props;
  const cite = (refs: number[]) => (refs.length ? (
    <button
      type="button"
      className="mr-meeting__cite"
      title={t(K("cite.label"), { n: refs.map((ref) => ref + 1).join(", ") })}
      aria-label={t(K("cite.label"), { n: refs.map((ref) => ref + 1).join(", ") })}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        event.currentTarget.dispatchEvent(new CustomEvent(MEETING_CITE_EVENT, { bubbles: true, detail: { refs } }));
      }}
      data-testid="meeting-draft-cite"
    >
      {refs[0] + 1}
    </button>
  ) : null);
  // as the page will hold it (summaryBlocks): @person task @date, **bold**, links said in the meeting
  const point = (item: SummaryPoint) => (
    <>
      {item.assignee ? (item.assignee_id ? <span className="mr-meeting__draft-mention">@{item.assignee}</span> : <strong>{item.assignee}: </strong>) : null}
      {item.assignee && item.assignee_id ? " " : null}
      {richWords(item.text)}
      {item.due ? <> <span className="mr-meeting__draft-mention is-date">{item.due}</span></> : null}
      {cite(item.cites ?? [])}
    </>
  );
  return (
    <div className={props.failed ? "mr-meeting__draft is-failed" : "mr-meeting__draft"} data-testid="meeting-summary-draft" aria-live="polite" aria-busy={!props.failed}>
      {props.failed ? (
        <div className="mr-meeting__note mr-meeting__note--action" data-testid="meeting-summary-partial">
          <span>{t(K("summary.partial"))}</span>
          {props.canRetry ? (
            <button type="button" className="mr-meeting__btn mr-meeting__btn--quiet" onClick={props.onRetry} data-testid="meeting-draft-regenerate">
              {t(K("action.regenerate"))}
            </button>
          ) : null}
        </div>
      ) : null}
      {summary.overview.map((item, index) => (
        <p key={`o${index}`} className="mr-meeting__draft-item" data-testid="meeting-draft-point">{point(item)}</p>
      ))}
      {summary.sections.map((section, at) => (
        <section key={`s${at}`} className="mr-meeting__draft-section">
          {section.title ? <h4 className="mr-meeting__draft-item" data-testid="meeting-draft-title">{section.emoji ? `${section.emoji} ${section.title}` : section.title}</h4> : null}
          {section.note ? <p className="mr-meeting__draft-item" data-testid="meeting-draft-note">{richWords(section.note)}</p> : null}
          {section.table && section.table.rows.length ? (
            <table className="mr-meeting__draft-table" data-testid="meeting-draft-table">
              <thead><tr>{section.table.columns.map((column, index) => <th key={index}>{richWords(column)}</th>)}</tr></thead>
              <tbody>
                {section.table.rows.map((row, index) => (
                  <tr key={index} className="mr-meeting__draft-item">
                    {row.cells.map((value, column) => <td key={column}>{richWords(value)}{column === row.cells.length - 1 ? cite(row.cites ?? []) : null}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {section.items.length ? (
            <ul className={section.kind === "action_items" ? "mr-meeting__draft-list is-tasks" : "mr-meeting__draft-list"}>
              {section.items.map((item, index) => (
                <li key={index} className="mr-meeting__draft-item" data-testid="meeting-draft-point">
                  {point(item)}
                  {item.children?.length ? (
                    <ul className="mr-meeting__draft-list">
                      {item.children.map((child, inner) => <li key={inner} className="mr-meeting__draft-item">{point(child)}</li>)}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {(section.quotes ?? []).map((quote, index) => (
            <blockquote key={`q${index}`} className="mr-meeting__draft-item mr-meeting__draft-quote">
              “{quote.text}”{quote.speaker ? <em> — {quote.speaker}</em> : null}{cite(quote.cites ?? [])}
            </blockquote>
          ))}
        </section>
      ))}
    </div>
  );
}

const RICH_WORDS = /\*\*(?<bold>.+?)\*\*|\[(?<label>[^\]\n]{1,200})\]\((?<href>https?:\/\/[^\s)]{1,2000})\)|(?<url>https?:\/\/[^\s<>()\]]*[^\s<>()\].,;:!?。，；：！？）】」』])/gu;

/** A point's words as the page will show them (summaryBlocks' richInline): bold, links. */
function richWords(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let key = 0;
  for (const match of text.matchAll(RICH_WORDS)) {
    const start = match.index ?? 0;
    if (start > at) out.push(text.slice(at, start));
    const groups = match.groups ?? {};
    if (groups.bold !== undefined) out.push(<strong key={key++}>{richWords(groups.bold)}</strong>);
    else {
      const href = groups.href ?? groups.url ?? "";
      out.push(<a key={key++} href={href} target="_blank" rel="noopener noreferrer nofollow">{groups.label ?? groups.url}</a>);
    }
    at = start + match[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
