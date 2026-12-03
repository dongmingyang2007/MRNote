"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { SlidingSegmentedControl } from "@/components/console/SlidingSegmentedControl";
import { GlassButton } from "@/components/console/glass/GlassButton";
import { useRegisterWindowSaveStatus } from "@/components/notebook/WindowCloseGuard";
import { useWindowManagerActions, type WindowState } from "@/components/notebook/WindowManager";
import { useWindowTitlebarSlot } from "@/components/notebook/window-dock-context";
import { OfficeDialogChromeProvider, officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import { ArrowLeft, MoreHorizontal, Play, Square, WandSparkles } from "@/components/office-ribbon/icons/houseIcons";
import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { useMenuPresence } from "@/lib/use-menu-presence";
import { useAssistantFlip } from "./useAssistantFlip";
import {
  AGENTS_CHANGED_EVENT, createAgent, deleteAgent, duplicateAgent, getAgent,
  runAgent, stopAllAgentRuns, trialRunAgent, updateAgent, readableTitle, DEFAULT_AGENT_OPTIONS,
  type Agent, type AgentRunHint,
} from "@/lib/mrnote-workspace/agents";

import { AgentSharing, AgentVersions } from "./AgentHistory";
import { AgentHome } from "./AgentHome";
import { AgentConversation, type AgentNotebookAuthority } from "./AgentConversation";
import { AgentNewHome } from "./AgentNewHome";
import { AgentSettingsPage } from "./AgentSettingsPage";
import { AgentSetupAssistant } from "./AgentSetupAssistant";
import { ConceptArtwork, type ConceptArtworkKind } from "@/components/notebook/art/ConceptArtwork";
import { AgentIcon } from "./AgentIcon";
import { SidebarRow } from "@/components/mrnote-workspace/workspace/SidebarRow";
import { EMPTY_FORM, failureText, formAsInput, formOf, incompleteTriggers, isTemplateId, templateForm, useT, type AgentForm, type T } from "./agentForm";
import styles from "./Agents.module.css";
import { AgentDeleteDialog, agentMenuEntries, mayDeleteAgent } from "./AgentMenu";
import settings from "./AgentSettings.module.css";
import floating from "@/components/console/glass/FloatingToolbar.module.css";

const announce = () => window.dispatchEvent(new Event(AGENTS_CHANGED_EVENT));

// ── the settings page with its top bar and the docked assistant (a new agent's and a saved one's) ─────────

function SetupLayout({ t, form, setForm, agent, dirty, saving, error, onSave, onDiscard, onRunNow, onTrialRun, onSaveThenRun, firstMessage, footer, disabled, focus, onBack, onHome, assistantOpen, onAssistantOpen, notebookId }: {
  t: T;
  notebookId?: string;
  form: AgentForm;
  setForm(next: AgentForm, changed?: Set<string>): void;
  agent: Agent | null;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  onSave(): void;
  onDiscard?(): void;
  onRunNow?(): void;
  onTrialRun?(): void;
  /** Changes not saved: a run runs the saved version; this saves first, then runs. */
  onSaveThenRun?(): void;
  firstMessage?: string | null;
  footer?: ReactNode;
  disabled?: boolean;
  /** A run's fix filled in here: its card comes into view and glows; a note asks to check it and save. */
  focus?: { section: string; at: number } | null;
  /** A new agent's way back to the start (describe it, a template, or by hand): the back button and the "Agents" crumb. */
  onBack?(): void;
  /** A saved agent's way back to its Home tab: its name in the crumbs. */
  onHome?(): void;
  /** The assistant's open state when the host draws the buttons (a saved agent: on its tabs' row). */
  assistantOpen?: boolean;
  onAssistantOpen?(open: boolean): void;
}) {
  const [changed, setChanged] = useState<Set<string>>(new Set());
  // a page or folder trigger with nothing chosen would never fire: said beside Save, and Save waits for it
  const missingTargets = incompleteTriggers(form.triggers);
  const [seenFocus, setSeenFocus] = useState(focus ?? null);
  if (focus && focus !== seenFocus) {
    // a new fix: its card glows like the assistant's changes (adjusted while rendering, not in an effect)
    setSeenFocus(focus);
    setChanged(new Set([focus.section]));
  }
  // a saved agent's settings in a narrow window (a phone, a window beside others) open with the assistant put
  // away: there it lies over the page and would hide it; the wand brings it back
  const [ownAssistant, setOwnAssistant] = useState(() => !(agent && typeof window !== "undefined" && window.innerWidth < 900));
  const assistant = assistantOpen ?? ownAssistant;
  const setAssistant = (next: boolean | ((open: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(assistant) : next;
    if (onAssistantOpen) onAssistantOpen(value); else setOwnAssistant(value);
  };
  // a saved agent's buttons are on its tabs' row (AgentView); a new agent's are here
  const ownToolbar = !onAssistantOpen;
  // the assistant slides in and out with MR's side-panel motion, and the settings' column moves with it (FLIP,
  // useAssistantFlip); reduced motion: it comes and goes at once

  const presence = useMenuPresence(assistant, 0);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  useAssistantFlip(layoutRef, assistant, flipPage, flipDock);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const scroll = useRef<HTMLDivElement | null>(null);
  // the page's sections, listed at the side (a task pane's groups); a narrow window shows them as a row on top
  const sections: SectionItem[] = [
    { id: "triggers", label: t("mrnoteWorkspace.agents.card.triggers"), art: "schedule" },
    { id: "instructions", label: t("mrnoteWorkspace.agents.instructions"), art: "page" },
    { id: "access", label: t("mrnoteWorkspace.agents.toolsAndAccess"), art: "connection" },
    { id: "advanced", label: t("mrnoteWorkspace.agents.card.advanced"), art: "advanced" },
    ...(agent ? [{ id: "versions", label: t("mrnoteWorkspace.agents.card.versions"), art: "versions" as const }] : []),
  ];
  useEffect(() => {
    if (changed.size === 0) return undefined;
    // the first card the assistant changed comes into view, and glows
    const first = scroll.current?.querySelector(changed.has("identity") ? "[data-testid='agent-settings-page']" : ["triggers", "instructions", "access", "advanced"].filter((id) => changed.has(id)).map((id) => `[data-section='${id}']`).join(",") || "#none");
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = setTimeout(() => setChanged(new Set()), 1800);
    return () => clearTimeout(timer);
  }, [changed]);
  const name = form.name.trim() || t("mrnoteWorkspace.agents.untitled");
  const state = error ? { tone: "error", text: error }
    : !agent ? { tone: "dirty", text: t("mrnoteWorkspace.agents.notRunningUntilSaved") }
    : dirty ? { tone: "dirty", text: t("mrnoteWorkspace.agents.unsaved") }
    : { tone: "saved", text: t("mrnoteWorkspace.agents.versionNow", { version: agent.version }) };
  return (
    <div ref={layoutRef} className={settings.layout} data-toolbar={ownToolbar ? "own" : "host"} data-assistant={assistant ? "open" : "closed"} data-testid="agent-setup">
      {/* the calendar's floating toolbar (components/console/glass/FloatingToolbar): separate glass buttons, no
          bar -- back; then save (create, for a new one) with its state inside the button (a saved agent's waiting changes: a
          dot before the word) and a tooltip, discard, the assistant */}
      {ownToolbar ? <div className={`${settings.topbar} ${floating.bar} ${floating.even} ${settings.compactBar}`} role="toolbar" aria-label={name}>
        <div className={floating.cluster}>
          {onBack || onHome ? (
            <GlassButton type="button" variant="secondary" size="small" className={floating.iconButton} aria-label={t("mrnoteWorkspace.agents.browser.back")}
              title={t("mrnoteWorkspace.agents.browser.back")} onClick={onBack ?? onHome} data-testid="agent-setup-back">
              <ArrowLeft size={18} aria-hidden />
            </GlassButton>
          ) : null}
        </div>
        <div className={floating.end}>
          <span className={settings.srOnly} role={state.tone === "error" ? "alert" : "status"} data-testid="agent-save-state">{state.text}</span>
          {error ? <span className={settings.saveError} role="presentation">{error}</span> : null}
          {missingTargets.length > 0 && !disabled ? (
            <span className={settings.saveError} role="status" data-testid="agent-needs-target">
              {missingTargets.map((what) => t(`mrnoteWorkspace.agents.needTarget.${what}`)).join(" · ")}
            </span>
          ) : null}
          {agent && dirty && onDiscard ? (
            <GlassButton type="button" variant="secondary" size="small" disabled={saving} onClick={onDiscard} data-testid="agent-discard">{t("mrnoteWorkspace.agents.discard")}</GlassButton>
          ) : null}
          {!disabled && (
            <GlassButton type="button" variant="primary" size="small" className={settings.saveGlass} disabled={saving || (agent !== null && !dirty) || missingTargets.length > 0} onClick={onSave}
              title={state.text} data-tone={state.tone} data-testid={agent ? "agent-save" : "agent-create"}>
              {agent && (state.tone === "dirty" || state.tone === "error") ? <span className={settings.saveDot} data-tone={state.tone} aria-hidden /> : null}
              {agent ? t("mrnoteWorkspace.agents.save") : t("mrnoteWorkspace.agents.create")}
            </GlassButton>
          )}
          <GlassButton type="button" variant="secondary" size="small" className={floating.iconButton} aria-pressed={assistant}
            aria-label={t("mrnoteWorkspace.agents.assistant.title")} title={t("mrnoteWorkspace.agents.assistant.title")}
            onClick={() => setAssistant((open) => !open)} data-testid="agent-assistant-toggle">
            <WandSparkles size={18} aria-hidden />
          </GlassButton>
        </div>
      </div> : null}
      <SectionNav t={t} sections={sections} scroll={scroll} agent={agent} form={form} />
      <div ref={scroll} className={settings.scroll}>
        {focus && dirty ? <p className={`${od.hint} ${styles.unresolvedNote}`} role="status" data-testid="agent-fix-prefilled">{t("mrnoteWorkspace.agents.hint.prefilled")}</p> : null}
        {unresolved.length > 0 ? <p className={`${od.hint} ${styles.unresolvedNote}`}>{t("mrnoteWorkspace.agents.unresolved", { names: unresolved.join(", ") })}</p> : null}
        <AgentSettingsPage t={t} form={form} onChange={(patch) => setForm({ ...form, ...patch })} disabled={disabled || saving} changed={changed} agent={agent} notebookId={agent?.notebook_id ?? notebookId} onRunNow={onRunNow} onTrialRun={onTrialRun} onSaveThenRun={agent && dirty ? onSaveThenRun : undefined}
          footer={footer} />
      </div>
      {presence.mounted && !disabled ? (
        <AgentSetupAssistant t={t} form={form} state={presence.state} firstMessage={firstMessage} onUnresolved={setUnresolved} notebookId={agent?.notebook_id ?? notebookId}
          onClose={() => setAssistant(false)}
          onApply={(next, touched) => { setForm(next, touched); setChanged(touched); }} />
      ) : null}
    </div>
  );
}

type SectionItem = { id: string; label: string; art: ConceptArtworkKind };

const flipPage = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-testid='agent-settings-page']");
const flipDock = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-testid='agent-setup-assistant']");

function SectionNav({ t, sections, scroll, agent, form }: { t: T; sections: readonly SectionItem[]; scroll: React.RefObject<HTMLDivElement | null>; agent: Agent | null; form: AgentForm }) {
  const [section, setSection] = useState(sections[0]?.id ?? "triggers");
  const heldUntil = useRef(0);
  const ids = sections.map((item) => item.id).join(",");
  useEffect(() => {
    const box = scroll.current;
    if (!box) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      if (performance.now() < heldUntil.current) return;
      const top = box.getBoundingClientRect().top + 24;
      const list = ids.split(",");
      let current = list[0] ?? "triggers";
      for (const id of list) {
        const at = box.querySelector(`[data-section='${id}']`)?.getBoundingClientRect().top;
        if (at !== undefined && at <= top) current = id;
      }
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) current = list[list.length - 1] ?? current;
      setSection((held) => (held === current ? held : current));
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(read); };
    const onEnd = () => { heldUntil.current = 0; };
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("scrollend", onEnd);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("scrollend", onEnd);
    };
  }, [ids, scroll]);
  const goTo = (id: string) => {
    setSection(id);
    heldUntil.current = performance.now() + 900;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroll.current?.querySelector(`[data-section='${id}']`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  };
  return (
    <nav className={settings.sectionNav} aria-label={t("mrnoteWorkspace.agents.sections")} data-testid="agent-section-nav">
      {/* the canvas sidebar's own rows (SidebarRow): its height, icon size, spacing and active state */}
      {sections.map(({ id, label, art }) => (
        <SidebarRow key={id} active={section === id} onClick={() => goTo(id)} data-testid={`agent-section-${id}`}
          icon={<ConceptArtwork kind={art} className={settings.sectionArt} />} label={label} />
      ))}
      {/* under the sections: the agent itself -- its name, what it does, whether it runs and when it last did */}
      <div className={settings.navAbout} data-testid="agent-section-about">
        <AgentIcon icon={form.icon} className={settings.navAboutArt} />
        <b>{form.name.trim() || t("mrnoteWorkspace.agents.untitled")}</b>
        {form.description ? <p>{form.description}</p> : null}
        {agent ? (
          <p className={settings.navStatus} data-state={agent.enabled ? "on" : "off"}>
            <span aria-hidden />{t(agent.enabled ? "mrnoteWorkspace.agents.navOn" : "mrnoteWorkspace.agents.navPaused")}
            {agent.last_run_at ? ` · ${t("mrnoteWorkspace.agents.lastRun", { when: new Date(agent.last_run_at).toLocaleString() })}` : ""}
          </p>
        ) : <p className={settings.navStatus} data-state="draft"><span aria-hidden />{t("mrnoteWorkspace.agents.notRunningUntilSaved")}</p>}
      </div>
    </nav>
  );
}

// ── a new agent ─────────────────────────────────────────────────────────────────────────────────

function NewAgent({ notebookId, windowId, request, onCreated }: { notebookId: string; windowId: string; request?: string; onCreated(agent: Agent): void }) {
  const t = useT();

  // as one typed in the first screen's box does
  const [phase, setPhase] = useState<"home" | "setup">(request ? "setup" : "home");
  const [form, setFormState] = useState<AgentForm>(EMPTY_FORM);
  const [first, setFirst] = useState<string | null>(request || null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<AgentForm>(EMPTY_FORM);
  const [pending, setPending] = useState<string | null>(null);
  // a draft not created yet is asked about before the window closes (the close guard every editor window uses)
  useRegisterWindowSaveStatus(windowId, saving ? "saving" : phase === "setup" && (form !== EMPTY_FORM || first !== null) ? "unsaved" : "saved");
  const create = async () => {
    setSaving(true);
    setError(null);
    try {
      const agent = await createAgent(formAsInput(form, t("mrnoteWorkspace.agents.untitled"), notebookId));
      announce();
      onCreated(agent);
    } catch (failure) {
      setError(failureText(failure, t("mrnoteWorkspace.agents.saveFailed")));
      setSaving(false);
    }
  };
  // the draft as a template (or an empty page) left it: changed since, another template asks before replacing it
  const applyTemplate = (id: string) => {
    if (!isTemplateId(id)) return;
    const next = templateForm(id, t);
    setFormState(next);
    setBaseline(next);
    setPending(null);
    setFirst(t(`mrnoteWorkspace.agents.template.${id}.request`));
    setPhase("setup");
  };
  if (phase === "home") {
    return (
      <AgentNewHome t={t}
        onDescribe={(request) => { setFirst(request); setPending(null); setPhase("setup"); }}
        onTemplate={(id) => { if (form !== baseline) setPending(id); else applyTemplate(id); }}
        onManual={() => { setFirst(null); setPending(null); setPhase("setup"); }}
        notice={pending ? (
          <div className={`${styles.banner} ${styles.rise}`} role="alert" data-testid="agent-replace-draft">
            <span className={styles.grow}>{t("mrnoteWorkspace.agents.replaceDraft", { name: form.name.trim() || t("mrnoteWorkspace.agents.untitled") })}</span>
            <GlassButton size="compact" variant="secondary" onClick={() => { setPending(null); setPhase("setup"); }} data-testid="agent-replace-keep">{t("mrnoteWorkspace.agents.keepDraft")}</GlassButton>
            <GlassButton size="compact" variant="primary" onClick={() => applyTemplate(pending)} data-testid="agent-replace-confirm">{t("mrnoteWorkspace.agents.replace")}</GlassButton>
          </div>
        ) : null} />
    );
  }
  return (
    <SetupLayout t={t} notebookId={notebookId} form={form} setForm={(next) => setFormState(next)} agent={null} dirty saving={saving} error={error} onSave={() => void create()} firstMessage={first}
      onBack={saving ? undefined : () => { setError(null); setPhase("home"); }} />
  );
}

// ── an agent ────────────────────────────────────────────────────────────────────────────────────

type Tab = "home" | "settings";

// the host resolves the notebook's authority for its windows (WindowContentRouter); a host that does not (a test)
// leaves the AI window waiting on it, as an AI window would
const NO_AUTHORITY: AgentNotebookAuthority = { resolved: true, workspaceId: null };

function AgentView({ agentId, windowId, notebookId, authority }: { agentId: string; windowId: string; notebookId: string; authority: AgentNotebookAuthority }) {
  const t = useT();
  const { renameWindow, closeWindow, openWindow } = useWindowManagerActions();
  const titlebarSlot = useWindowTitlebarSlot();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>("home");

  // not a box of its own): its first send opens that conversation in place, the same AI window filling the home;
  // a row opens one of its conversations (AGENT-UNIFY S1/S4). `key` remounts the window: a fresh draft after Back,
  // or the conversation a row named.
  const chatEpoch = useRef(0);
  const [chat, setChat] = useState<{ key: string; id?: string; open: boolean }>({ key: "draft-0", open: false });

  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [activityKey, setActivityKey] = useState(0);
  const backHome = useCallback(() => { chatEpoch.current += 1; setChat({ key: `draft-${chatEpoch.current}`, open: false }); }, []);
  const conversation = chat.open ? chat : null;
  const [form, setFormState] = useState<AgentForm>(EMPTY_FORM);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [focus, setFocus] = useState<{ section: string; at: number } | null>(null);
  // saved elsewhere (another window, another person) while this one holds changes: a newer version is waiting
  const [newer, setNewer] = useState<Agent | null>(null);

  // list); the wand on the tabs' row brings it. A new agent's setup still opens with it (SetupLayout's own)
  const [assistantOpen, setAssistantOpen] = useState(false);
  // deleted elsewhere while this window was open
  const [gone, setGone] = useState(false);
  // settings changed and not saved are asked about before the window closes
  useRegisterWindowSaveStatus(windowId, saving ? "saving" : dirty ? "unsaved" : "saved");
  // what this window holds, read by the follow below; set at once on adopt, so this window's own save (announced
  // before it renders again) is not taken for a save made elsewhere
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const versionRef = useRef<number | null>(null);
  versionRef.current = agent?.version ?? null;
  const adopt = useCallback((next: Agent) => {
    versionRef.current = next.version;
    dirtyRef.current = false;
    setAgent(next);
    setFormState(formOf(next));
    setDirty(false);
    setNewer(null);
    renameWindow(windowId, next.name);
  }, [renameWindow, windowId]);
  useEffect(() => {
    void getAgent(agentId).then(adopt).catch(() => setMissing(true));
  }, [agentId, adopt]);
  // another window of this tab saved, paused or deleted an agent: this one follows -- at once when it holds no
  // changes, else it says a newer version is waiting (nothing it holds is dropped without the person's word)
  useEffect(() => {
    const follow = () => {
      void getAgent(agentId).then((latest) => {
        if (latest.version === versionRef.current) return;
        if (dirtyRef.current) setNewer(latest);
        else adopt(latest);
      }).catch((failure) => {
        if ((failure as { status?: number } | null)?.status === 404) setGone(true);
      });
    };
    window.addEventListener(AGENTS_CHANGED_EVENT, follow);
    return () => window.removeEventListener(AGENTS_CHANGED_EVENT, follow);
  }, [agentId, adopt]);
  if (missing || gone) return <div className={styles.center}><p className={od.hint} data-testid="agent-gone">{t(gone ? "mrnoteWorkspace.agents.deletedElsewhere" : "mrnoteWorkspace.agents.loadFailed")}</p></div>;
  if (!agent) return <div className={styles.center} aria-busy="true" />;
  const canEdit = agent.your_level === "owner" || agent.your_level === "full" || agent.your_level === "edit";
  const setEnabled = (enabled: boolean) => void updateAgent(agent.id, { enabled })
    .then((next) => { if (dirty) { setAgent(next); setFormState((held) => ({ ...held, enabled: next.enabled })); } else adopt(next); announce(); })
    .catch((failure) => setError(failureText(failure, t("mrnoteWorkspace.agents.saveFailed"))));
  // `over`: the newer version the person chose to save over (they saw it and kept theirs)
  const save = async (over?: Agent): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      adopt(await updateAgent(agent.id, { ...formAsInput(form, t("mrnoteWorkspace.agents.untitled")), base_version: (over ?? agent).version }));
      announce();
      return true;
    } catch (failure) {
      if ((failure as { code?: string } | null)?.code === "agent_changed") {
        void getAgent(agent.id).then(setNewer).catch(() => setGone(true));
      } else {
        setError(failureText(failure, t("mrnoteWorkspace.agents.saveFailed")));
      }
      return false;
    } finally {
      setSaving(false);
    }
  };
  // a run's fix that widens what the agent may do: the settings open with it filled in and their card marked;

  const fix = (hint: AgentRunHint) => {
    void (async () => {
      const options = { ...DEFAULT_AGENT_OPTIONS, ...(form.options ?? {}) };
      let next: AgentForm = form;
      let section = "access";
      if (hint.kind === "grant") {
        const title = await readableTitle(hint.type, hint.id);
        const held = form.access.filter((grant) => !(grant.type === hint.type && grant.id === hint.id));
        next = { ...form, access: [...held, { type: hint.type, id: hint.id, level: hint.level, title: title || null, available: true }] };
      } else if (hint.kind === "web") {
        next = { ...form, web_access: true };
      } else if (hint.kind === "trusted") {
        next = { ...form, options: { ...options, trusted_domains: [...new Set([...options.trusted_domains, hint.domain])] } };
        section = "advanced";
      } else if (hint.kind === "memory") {
        next = { ...form, memory_enabled: true };
        section = "advanced";
      } else if (hint.kind === "limits") {
        next = { ...form, options: hint.which === "steps" ? { ...options, max_steps: Math.min(50, options.max_steps * 2) } : { ...options, max_minutes: Math.min(120, options.max_minutes * 2) } };
        section = "advanced";
      } else {
        return;
      }
      setFormState(next);
      setDirty(true);
      setFocus({ section, at: Date.now() });
      backHome();
      setTab("settings");
    })();
  };
  const trialRun = () => {
    void trialRunAgent(agent.id).then(() => { backHome(); setTab("home"); }).catch((failure) => setError(failureText(failure, t("mrnoteWorkspace.agents.runFailed"))));
  };
  const runNow = () => {
    void runAgent(agent.id).then(() => { backHome(); setTab("home"); setActivityKey((key) => key + 1); }).catch((failure) => setError(failureText(failure, t("mrnoteWorkspace.agents.runFailed"))));
  };
  // the agent's one menu (AgentMenu): the same entries here, on its sidebar row and its right-click
  const entries: PointerContextMenuEntry[] = agentMenuEntries(t, agent, {
    onNewChat: () => { backHome(); setTab("home"); },
    onRunNow: runNow,
    onDuplicate: () => void duplicateAgent(agent.id).then((copy) => { announce(); openWindow({ type: "agent", title: copy.name, meta: { notebookId, agentId: copy.id } }); }),
    onSetEnabled: setEnabled,
    onDelete: () => setConfirmDelete(true),
  });
  const more = (
    // the window titlebar's own button (wm-titlebar-btn: secondary text colour, hover background, focus ring), its

    <button type="button" className={`wm-titlebar-btn ${styles.moreButton}`} aria-label={t("mrnoteWorkspace.agents.more")} title={t("mrnoteWorkspace.agents.more")} data-testid="agent-more"
      aria-haspopup="menu" aria-expanded={menu !== null}
      onClick={(event) => { const r = event.currentTarget.getBoundingClientRect(); setMenu({ x: r.right - 220, y: r.bottom + 4 }); }}>
      <MoreHorizontal size={20} aria-hidden />
    </button>
  );
  const tabs = (
    <SlidingSegmentedControl<Tab>
      value={tab}
      onChange={setTab}
      ariaLabel={agent.name}
      semantic="tabs"
      size="compact"
      testId="agent-tabs"
      options={[
        { value: "home", label: t("mrnoteWorkspace.agents.tab.home"), testId: "agent-tab-home" },
        { value: "settings", label: t("mrnoteWorkspace.agents.tab.settings"), testId: "agent-tab-settings", badge: dirty ? <span className={styles.dirtyDot} aria-label={t("mrnoteWorkspace.agents.unsaved")} /> : undefined },
      ]}
    />
  );
  return (
    <div className={styles.agentView} data-testid="agent-window" data-agent-id={agent.id}>
      {/* */}
      <div className={`${styles.tabsRow} ${tab === "home" && !conversation ? styles.tabsRowCompact : `${floating.bar} ${floating.even} ${settings.compactBar}`}`}>
        {tab === "home" && conversation ? (

          <GlassButton type="button" variant="secondary" size="small" className={floating.iconButton} onClick={backHome}
            aria-label={t("mrnoteWorkspace.agents.backHome")} title={t("mrnoteWorkspace.agents.backHome")} data-testid="agent-chat-back">
            <ArrowLeft size={18} aria-hidden />
          </GlassButton>
        ) : <AgentIcon icon={agent.icon} className={styles.agentBadge} />}
        {tabs}
        {tab === "home" && !conversation ? (
          <div className={`${floating.end} ${styles.tabsTools}`} role="toolbar" aria-label={agent.name}>
            {running ? (
              <>
                {/* */}
                <span className={styles.runningState} role="status" data-testid="agent-running">{`${t("mrnoteWorkspace.agents.status.running")}…`}</span>
                <GlassButton type="button" variant="secondary" size="compact" className={styles.rowIconButton} disabled={stopping || !canEdit} data-testid="agent-stop-runs"
                  title={t("mrnoteWorkspace.agents.home.stopAll")} aria-label={t("mrnoteWorkspace.agents.home.stopAll")}
                  onClick={() => { setStopping(true); void stopAllAgentRuns(agent.id).then(() => setActivityKey((key) => key + 1)).catch(() => undefined).finally(() => setStopping(false)); }}>
                  <Square size={12} color="currentColor" aria-hidden />
                </GlassButton>
              </>
            ) : (
              <GlassButton type="button" variant="primary" size="compact" className={styles.rowButton} onClick={() => runNow()} data-testid="agent-home-run-now">
                <Play size={12} color="currentColor" aria-hidden />{t("mrnoteWorkspace.agents.runNow")}
              </GlassButton>
            )}
          </div>
        ) : null}
        {/* */}
        {tab === "settings" && canEdit ? (
          <div className={`${floating.end} ${styles.tabsTools}`} role="toolbar" aria-label={agent.name}>
            <span className={settings.srOnly} role={error ? "alert" : "status"} data-testid="agent-save-state">
              {error ?? (dirty ? t("mrnoteWorkspace.agents.unsaved") : t("mrnoteWorkspace.agents.versionNow", { version: agent.version }))}
            </span>
            {dirty ? (
              <GlassButton type="button" variant="secondary" size="small" disabled={saving} data-testid="agent-discard"
                onClick={() => { setFormState(formOf(agent)); setDirty(false); setError(null); }}>{t("mrnoteWorkspace.agents.discard")}</GlassButton>
            ) : null}
            <GlassButton type="button" variant="primary" size="small" className={settings.saveGlass} disabled={saving || !dirty} data-testid="agent-save"
              title={error ?? (dirty ? t("mrnoteWorkspace.agents.unsaved") : t("mrnoteWorkspace.agents.versionNow", { version: agent.version }))}
              onClick={() => void save()}>
              {error || dirty ? <span className={settings.saveDot} data-tone={error ? "error" : "dirty"} aria-hidden /> : null}
              {t("mrnoteWorkspace.agents.save")}
            </GlassButton>
            <GlassButton type="button" variant="secondary" size="small" className={floating.iconButton} aria-pressed={assistantOpen}
              aria-label={t("mrnoteWorkspace.agents.assistant.title")} title={t("mrnoteWorkspace.agents.assistant.title")}
              onClick={() => setAssistantOpen((open) => !open)} data-testid="agent-assistant-toggle">
              <WandSparkles size={18} aria-hidden />
            </GlassButton>
          </div>
        ) : null}
        {titlebarSlot ? createPortal(<div className="ai-panel-header-actions ai-panel-header-actions--titlebar">{more}</div>, titlebarSlot) : <span className={styles.tabsEnd}>{more}</span>}
      </div>
      {newer && (
        <div className={`${styles.banner} ${styles.rise}`} role="alert" data-testid="agent-newer">
          <span className={styles.grow}>{t("mrnoteWorkspace.agents.changedElsewhere", { version: newer.version })}</span>
          <GlassButton size="compact" variant="secondary" onClick={() => adopt(newer)} data-testid="agent-newer-load">{t("mrnoteWorkspace.agents.loadSaved")}</GlassButton>
          <GlassButton size="compact" variant="secondary" disabled={saving} onClick={() => void save(newer)} data-testid="agent-newer-keep">{t("mrnoteWorkspace.agents.keepMine")}</GlassButton>
        </div>
      )}
      {error && tab !== "settings" && (
        <div className={`${styles.banner} ${styles.rise}`} role="alert" data-testid="agent-error">
          <span className={styles.grow}>{error}</span>
          <GlassButton size="compact" variant="secondary" onClick={() => setError(null)}>{t("mrnoteWorkspace.agents.close")}</GlassButton>
        </div>
      )}
      {agent.enabled && agent.last_error === "owner_left" && (

        <div className={`${styles.banner} ${styles.rise}`} role="status" data-testid="agent-owner-left">
          <span className={styles.grow}>{t("mrnoteWorkspace.agents.owner.left")}</span>
        </div>
      )}
      {!agent.enabled && (
        <div className={`${styles.banner} ${styles.rise}`} role="status" data-testid="agent-paused">
          <span className={styles.grow}>{agent.last_error === "editors_lost_access" ? t("mrnoteWorkspace.agents.pausedLostAccess")
            : agent.last_error ? t("mrnoteWorkspace.agents.pausedBecause", { error: agent.last_error }) : t("mrnoteWorkspace.agents.pausedNote")}</span>
          {canEdit && <GlassButton size="compact" variant="secondary" onClick={() => setEnabled(true)} data-testid="agent-resume">{t("mrnoteWorkspace.agents.resume")}</GlassButton>}
        </div>
      )}
      <div className={styles.tabBody} key={tab}>
        {tab === "home" && (
          <AgentHome t={t} agent={agent} canEdit={canEdit} onFix={fix} conversing={Boolean(conversation)} onRunning={setRunning} refreshKey={activityKey}
            onOpenSettings={(section) => { setFocus({ section, at: Date.now() }); backHome(); setTab("settings"); }}
            onOpenThread={(id) => setChat({ key: `chat-${id}`, id, open: true })}
            composer={(
              <AgentConversation key={chat.key} agent={agent} notebookId={notebookId} authority={authority}
                conversationId={chat.id} composerOnly={!chat.open} placeholder={t("mrnoteWorkspace.agents.home.assign", { name: agent.name })}
                onResolved={(id) => setChat((held) => (held.open ? held : { ...held, id, open: true }))} />
            )} />
        )}
        {tab === "settings" && (
          <SetupLayout t={t} notebookId={notebookId} form={form} agent={agent} dirty={dirty} saving={saving} error={error} disabled={!canEdit} focus={focus} onHome={() => setTab("home")}
            assistantOpen={assistantOpen && canEdit} onAssistantOpen={setAssistantOpen}
            setForm={(next) => { setFormState(next); setDirty(true); }}
            onSave={() => void save()} onDiscard={() => { setFormState(formOf(agent)); setDirty(false); setError(null); }} onRunNow={runNow} onTrialRun={trialRun} onSaveThenRun={() => void save().then((saved) => { if (saved) runNow(); })}
            footer={<div className={settings.foot}>{canEdit && <AgentVersions t={t} agent={agent} onRestored={adopt} />}<AgentSharing t={t} agent={agent} onTransferred={adopt} />
              {mayDeleteAgent(agent) ? (

                <section className={styles.dangerZone} data-testid="agent-danger-zone" aria-label={t("mrnoteWorkspace.agents.deleteAgent")}>
                  <h3>{t("mrnoteWorkspace.agents.deleteAgent")}</h3>
                  <p>{t("mrnoteWorkspace.agents.deleteRestorable")}</p>
                  <button type="button" className={styles.dangerButton} onClick={() => setConfirmDelete(true)} data-testid="agent-settings-delete">{t("mrnoteWorkspace.agents.deleteAgent")}</button>
                </section>
              ) : null}
            </div>} />
        )}
      </div>
      {menu && <PointerContextMenu x={menu.x} y={menu.y} label={t("mrnoteWorkspace.agents.more")} entries={entries} onClose={() => setMenu(null)} testId="agent-menu" ownerWindowId={windowId} />}
      <AgentDeleteDialog t={t} name={agent.name} open={confirmDelete} onCancel={() => setConfirmDelete(false)}
        onConfirm={() => { setConfirmDelete(false); void deleteAgent(agent.id).then(() => { announce(); closeWindow(windowId); }).catch((failure) => setError(failureText(failure, t("mrnoteWorkspace.agents.deleteFailed")))); }} />
    </div>
  );
}

export default function AgentWindow({ window: windowState, notebookAuthority }: { window: WindowState; notebookAuthority?: AgentNotebookAuthority }) {
  const { updateWindowMeta, renameWindow } = useWindowManagerActions();
  const notebookId = windowState.meta.notebookId ?? "";
  const agentId = windowState.meta.agentId;
  const request = windowState.meta.request || undefined;
  const body = useMemo(() => (agentId
    ? <AgentView key={agentId} agentId={agentId} windowId={windowState.id} notebookId={notebookId} authority={notebookAuthority ?? NO_AUTHORITY} />
    : <NewAgent notebookId={notebookId} windowId={windowState.id} request={request}
        onCreated={(agent) => { renameWindow(windowState.id, agent.name); updateWindowMeta(windowState.id, { agentId: agent.id, request: "" }); }} />),
  [agentId, notebookId, notebookAuthority, request, windowState.id, renameWindow, updateWindowMeta]);
  // the agent's dialogs (connect a server, the catalogue, a batch, memory, sign-in) take the office dialog
  // chrome: its fields are laid out (a label over its control) and its card is opaque in every engine
  return <OfficeDialogChromeProvider tone="neutral"><div className={styles.window}>{body}</div></OfficeDialogChromeProvider>;
}
