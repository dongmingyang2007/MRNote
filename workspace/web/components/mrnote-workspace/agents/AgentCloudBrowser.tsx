"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from "react";

import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import { ArrowLeft, Globe } from "@/components/office-ribbon/icons/houseIcons";
import {
  browserView, closeBrowser, finishBrowserSignIn, sendBrowserInput, setBrowserHolder, startBrowserSignIn,
  type BrowserInput, type BrowserSite, type BrowserView,
} from "@/lib/mrnote-workspace/connectors";

import type { T } from "./agentForm";
import styles from "./AgentSettings.module.css";

const KEYS = new Set(["Enter", "Backspace", "Tab", "Escape", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/** The live picture of the browser, driven by the person. */
export function CloudBrowserScreen({ t, active }: { t: T; active: boolean }) {
  const [view, setView] = useState<BrowserView | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const seq = useRef<number | undefined>(undefined);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const next = await browserView(seq.current);
        if (!live) return;
        setView(next);
        if (next.frame) { setFrame(next.frame); seq.current = next.seq; }
      } catch { /* the next tick asks again */ }
      if (live) timer = setTimeout(() => void tick(), 700);
    };
    void tick();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [active]);
  const send = useCallback((event: BrowserInput) => { void sendBrowserInput(event).catch(() => undefined); }, []);
  const point = (event: { clientX: number; clientY: number }) => {
    const rect = box.current?.getBoundingClientRect();
    const width = view?.width ?? 1280;
    const height = view?.height ?? 800;
    if (!rect) return { x: 0, y: 0 };
    return { x: Math.round(((event.clientX - rect.left) / rect.width) * width), y: Math.round(((event.clientY - rect.top) / rect.height) * height) };
  };
  return (
    <div className={styles.browser} data-testid="agent-cloud-browser">
      <div className={styles.browserBar}>
        <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.browser.back")} title={t("mrnoteWorkspace.agents.browser.back")} onClick={() => send({ kind: "back" })}>
          <ArrowLeft size={13} aria-hidden />
        </button>
        <Globe size={13} aria-hidden />
        <span className={styles.browserUrl}>{view?.url || "…"}</span>
      </div>
      <div
        ref={box}
        className={styles.browserScreen}
        tabIndex={0}
        role="application"
        aria-label={view?.title || t("mrnoteWorkspace.agents.browser.title")}
        onClick={(event: MouseEvent<HTMLDivElement>) => { event.currentTarget.focus(); send({ kind: "click", ...point(event) }); }}
        onWheel={(event: WheelEvent<HTMLDivElement>) => send({ kind: "scroll", ...point(event), dx: Math.round(event.deltaX), dy: Math.round(event.deltaY) })}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (KEYS.has(event.key)) { event.preventDefault(); send({ kind: "key", key: event.key }); }
          else if (event.key.length === 1) { event.preventDefault(); send({ kind: "type", text: event.key }); }
        }}
        onPaste={(event) => { const text = event.clipboardData.getData("text"); if (text) { event.preventDefault(); send({ kind: "type", text }); } }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a live frame (data: URL), never an optimisable asset */}
        {frame ? <img src={`data:image/jpeg;base64,${frame}`} alt="" draggable={false} /> : <div className={styles.browserWait}>{t("mrnoteWorkspace.agents.browser.starting")}</div>}
      </div>
      <p className={styles.rowHint}>{t("mrnoteWorkspace.agents.browser.youDrive")}</p>
    </div>
  );
}

/** Sign in to a site in the cloud browser, then keep only its session. */
export function CloudBrowserSignIn({ t, open, site, onClose, onSaved }: { t: T; open: boolean; site?: string; onClose(): void; onSaved(site: BrowserSite): void }) {
  const [url, setUrl] = useState(site ? `https://${site}` : "");
  const [domain, setDomain] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const started = await startBrowserSignIn(url.trim());
      setDomain(started.domain);
    } catch (failure) {
      setError((failure as { message?: string })?.message || t("mrnoteWorkspace.agents.browser.unavailable"));
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    if (!domain) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await finishBrowserSignIn(domain));
    } catch (failure) {
      setError((failure as { message?: string })?.message || t("mrnoteWorkspace.agents.browser.notSignedIn"));
      setBusy(false);
    }
  };
  return (
    <OfficeDialogShell
      open={open}
      title={domain ? t("mrnoteWorkspace.agents.browser.signInTo", { domain }) : t("mrnoteWorkspace.agents.connection.website")}
      description={t("mrnoteWorkspace.agents.browser.lead")}
      defaultActionLabel={domain ? t("mrnoteWorkspace.agents.browser.done") : t("mrnoteWorkspace.agents.browser.open")}
      cancelActionLabel={t("mrnoteWorkspace.agents.close")}
      defaultActionDisabled={busy || (!domain && !url.trim())}
      busy={busy}
      busyActionLabel={t("mrnoteWorkspace.agents.connection.connecting")}
      onDefaultAction={() => void (domain ? finish() : start())}
      onCancel={() => { if (domain) void closeBrowser().catch(() => undefined); onClose(); }}
      className={styles.browserDialog}
      testIdPrefix="agent-browser-signin"
    >
      {!domain ? (
        <div className={od.field}>
          <label className={od.label} htmlFor="agent-browser-url">{t("mrnoteWorkspace.agents.browser.address")}</label>
          <input id="agent-browser-url" type="url" value={url} placeholder="https://github.com/login" spellCheck={false} autoFocus
            onChange={(event) => setUrl(event.target.value)} data-testid="agent-browser-url" />
        </div>
      ) : <CloudBrowserScreen t={t} active={open} />}
      {error ? <p className={od.error} role="alert">{error}</p> : null}
    </OfficeDialogShell>
  );
}

/** Take the browser over after a run stopped at a sign-in page or a check, then hand it back. */
export function CloudBrowserTakeover({ t, open, onClose }: { t: T; open: boolean; onClose(): void }) {
  useEffect(() => { if (open) void setBrowserHolder("person").catch(() => undefined); }, [open]);
  return (
    <OfficeDialogShell
      open={open}
      title={t("mrnoteWorkspace.agents.browser.takeover")}
      description={t("mrnoteWorkspace.agents.browser.takeoverLead")}
      defaultActionLabel={t("mrnoteWorkspace.agents.browser.handBack")}
      cancelActionLabel={t("mrnoteWorkspace.agents.close")}
      showCancelAction={false}
      onDefaultAction={() => { void setBrowserHolder("ai").catch(() => undefined); onClose(); }}
      onCancel={() => { void setBrowserHolder("ai").catch(() => undefined); onClose(); }}
      className={styles.browserDialog}
      testIdPrefix="agent-browser-takeover"
    >
      <CloudBrowserScreen t={t} active={open} />
    </OfficeDialogShell>
  );
}
