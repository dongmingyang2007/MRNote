"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Download, MessageSquare, MoreHorizontal, RefreshCw, Rows3, Square } from "@/components/office-ribbon/icons/houseIcons";
import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { agentAnalytics, agentConversations, agentOutputText, agentRuns, exportAgentConversations, grantName, runsNeedingYou, stopAllAgentRuns, type Agent, type AgentAnalytics, type AgentConversation, type AgentRun, type AgentRunHint } from "@/lib/mrnote-workspace/agents";

import { BatchDialog, RunCard } from "./AgentActivity";
import type { T } from "./agentForm";
import styles from "./AgentHome.module.css";

import "@/styles/ai-composer.css";
import "@/styles/ai-panel-docked.css";
import { AgentIcon } from "./AgentIcon";
import { useOnScreenPoll } from "./useOnScreenPoll";

type Filter = "all" | "chats" | "automations" | "attention";

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function agentStatusChips(t: T, agent: Agent): { key: string; label: string; section: string; tone?: "off" }[] {
  const chips: { key: string; label: string; section: string; tone?: "off" }[] = [
    { key: "enabled", label: agent.enabled ? t("mrnoteWorkspace.agents.home.chipEnabled") : t("mrnoteWorkspace.agents.paused"), section: "triggers", ...(agent.enabled ? {} : { tone: "off" as const }) },
  ];
  const kinds = [...new Set(agent.triggers.map((trigger) => trigger.type))];
  if (kinds.length) chips.push({ key: "triggers", label: kinds.slice(0, 2).map((kind) => t(`mrnoteWorkspace.agents.triggerType.${kind}`)).join(" · ") + (kinds.length > 2 ? ` +${kinds.length - 2}` : ""), section: "triggers" });

  else chips.push({ key: "triggers", label: t("mrnoteWorkspace.agents.home.chipNoTrigger"), section: "triggers", tone: "off" });

  const named = (...levels: string[]) => agent.access.filter((grant) => levels.includes(grant.level) && grant.available !== false && !grant.hidden && !grant.lost)
    .map((grant) => (grant.title ? grantName(t, grant) : t("mrnoteWorkspace.agents.undo.untitled")));
  const readable = [...named("read"), ...named("comment")];
  // a workspace given at 可新建页面 is written in too (what it makes there)
  const editable = named("edit", "create");
  if (readable.length) chips.push({ key: "read", label: t("mrnoteWorkspace.agents.home.chipCanRead", { names: readable.slice(0, 2).join("、") + (readable.length > 2 ? ` +${readable.length - 2}` : "") }), section: "access" });
  chips.push(editable.length
    ? { key: "write", label: t("mrnoteWorkspace.agents.home.chipCanEdit", { names: editable.slice(0, 2).join("、") + (editable.length > 2 ? ` +${editable.length - 2}` : "") }), section: "access" }
    : { key: "write", label: t("mrnoteWorkspace.agents.home.chipCannotWrite"), section: "access", tone: "off" });
  chips.push(agent.web_access ? { key: "web", label: t("mrnoteWorkspace.agents.home.chipWeb"), section: "access" } : { key: "web", label: t("mrnoteWorkspace.agents.home.chipNoWeb"), section: "access", tone: "off" });
  return chips;
}

export function AgentHome({ t, agent, canEdit, onOpenThread, composer, conversing = false, onFix, onOpenSettings, onRunning, refreshKey = 0 }: {
  t: T; agent: Agent; canEdit: boolean;
  /** A status chip: the settings open at its section (and the description's prompt, at the top). */
  onOpenSettings?(section: string): void;
  /** Whether any of its runs is running (the window's 立即运行 turns into 运行中… with Stop). */
  onRunning?(running: boolean): void;
  /** Changed by the window when it started or stopped runs: the activity is read again at once. */
  refreshKey?: number;
  /** A run's fix that changes the settings: opened there, filled in, for the person to save. */
  onFix?(hint: AgentRunHint): void;
  /** One of its conversations (AGENT-UNIFY S4: an AI chat conversation), opened in the AI window. */
  onOpenThread(conversationId: string): void;

  composer: ReactNode;
  /** The composer's conversation is open: the home steps aside (the same element stays mounted, so the send that
   * opened it goes on). */
  conversing?: boolean;
}) {
  const [runs, setRuns] = useState<AgentRun[] | null>(null);
  const [threads, setThreads] = useState<AgentConversation[]>([]);
  // B39: its runs counted for those who may change it (never what they cost)
  const [numbers, setNumbers] = useState<AgentAnalytics | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [batching, setBatching] = useState(false);
  const [stopping, setStopping] = useState(false);
  const homeRef = useRef<HTMLDivElement | null>(null);
  // its runs and conversations, one round at a time (a trigger's run said as a turn is in the runs, not here)
  const loadActivity = useCallback(() => Promise.all([
    agentRuns(agent.id).then(setRuns).catch(() => setRuns([])),
    agentConversations(agent.id).then((rows) => setThreads(rows.filter((row) => !row.unattended))).catch(() => setThreads([])),
  ]), [agent.id]);
  const running = (runs ?? []).some((run) => run.running);

  const refreshActivity = useOnScreenPoll(homeRef, loadActivity, { busy: running, enabled: !conversing });
  // the 30 days' numbers change when a run ends, not every round
  const [numbersKey, setNumbersKey] = useState(0);
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) setNumbersKey((key) => key + 1);
    wasRunning.current = running;
  }, [running]);
  useEffect(() => {
    if (!canEdit || conversing) return;
    void agentAnalytics(agent.id).then(setNumbers).catch(() => setNumbers(null));
  }, [agent.id, canEdit, conversing, numbersKey, refreshKey]);
  useEffect(() => { if (refreshKey) refreshActivity(); }, [refreshKey, refreshActivity]);
  const load = useCallback(() => { refreshActivity(); setNumbersKey((key) => key + 1); }, [refreshActivity]);
  const automations = useMemo(() => (runs ?? []).filter((run) => run.trigger.type !== "chat" && run.trigger.type !== "conversation"), [runs]);
  const waiting = useMemo(() => runsNeedingYou(automations), [automations]);
  const waitingIds = useMemo(() => new Set(waiting.map((run) => run.id)), [waiting]);
  const shownRuns = automations.filter((run) => filter === "all" || filter === "automations" || (filter === "attention" && waitingIds.has(run.id)));
  const shownThreads = filter === "all" || filter === "chats" ? threads : [];
  useEffect(() => { onRunning?.(running); }, [running, onRunning]);
  const [toolsMenu, setToolsMenu] = useState<{ x: number; y: number } | null>(null);
  const exportCsv = () => {
    const rows = [["started", "trigger", "status", "answer", "error"], ...(runs ?? []).map((run) => [
      run.created_at ?? "", t(`mrnoteWorkspace.agents.runTrigger.${String(run.trigger.type ?? "manual")}`), t(`mrnoteWorkspace.agents.status.${run.status}`), agentOutputText(run.output ?? "").slice(0, 500), run.error ?? "",
    ])];
    const blob = new Blob(["﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${agent.name || "agent"}-activity.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const canExport = agent.your_level === "owner" || agent.your_level === "full";
  const [exporting, setExporting] = useState<{ since: string; until: string; failed?: boolean } | null>(null);
  const openExport = () => {
    const until = new Date();
    const since = new Date(until.getTime() - 30 * 86400000);
    setExporting({ since: since.toISOString().slice(0, 10), until: until.toISOString().slice(0, 10) });
  };
  const downloadConversations = () => {
    if (!exporting) return;
    const { since, until } = exporting;
    void exportAgentConversations(agent.id, since, until).then((blob) => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${agent.name || "agent"}-conversations-${since}-${until}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setExporting(null);
    }).catch(() => setExporting((held) => (held ? { ...held, failed: true } : held)));
  };
  return (
    <div ref={homeRef} className={styles.home} data-testid="agent-home" data-conversing={conversing || undefined}>
      <div className={styles.column}>
        {conversing ? null : <header className={styles.identity} data-testid="agent-home-header">
          <AgentIcon icon={agent.icon} className={styles.icon} />
          <div className={styles.identityText}>
            <h2 className={styles.name}>{agent.name}</h2>
            {agent.description ? <p className={styles.description}>{agent.description}</p> : canEdit ? (
              <button type="button" className={styles.addDescription} onClick={() => onOpenSettings?.("identity")} data-testid="agent-home-add-description">{t("mrnoteWorkspace.agents.descriptionPlaceholder")}</button>
            ) : null}
            <div className={styles.chips} data-testid="agent-home-chips">
              {agentStatusChips(t, agent).map((chip) => (
                <button key={chip.key} type="button" className={styles.chip} data-tone={chip.tone} disabled={!onOpenSettings || !canEdit}
                  onClick={() => onOpenSettings?.(chip.section)} data-testid={`agent-home-chip-${chip.key}`}>{chip.label}</button>
              ))}
              {agent.triggers.length === 0 && onOpenSettings && canEdit ? (
                <button type="button" className={styles.addDescription} onClick={() => onOpenSettings("triggers")} data-testid="agent-home-add-trigger">
                  {t("mrnoteWorkspace.agents.home.addTrigger")}
                </button>
              ) : null}
              {/* */}
              {waiting.length > 0 ? (
                <button type="button" className={styles.chip} data-tone="ask" aria-pressed={filter === "attention"}
                  onClick={() => setFilter((held) => (held === "attention" ? "all" : "attention"))} data-testid="agent-home-attention">
                  {t("mrnoteWorkspace.agents.home.attention", { count: waiting.length })}
                </button>
              ) : null}
            </div>
          </div>
        </header>}
        <div className={styles.chat} data-testid="agent-home-composer">{composer}</div>
        {conversing ? null : <>

        {numbers && numbers.runs > 0 ? (
          <section className={styles.recentHead} aria-label={t("mrnoteWorkspace.agents.analytics.title")} data-testid="agent-analytics">
            <h3>{t("mrnoteWorkspace.agents.analytics.title")}</h3>
            <span className={styles.meta}>{t("mrnoteWorkspace.agents.analytics.runs", { count: numbers.runs })}</span>
            {numbers.success_rate !== null ? <span className={styles.meta}>{t("mrnoteWorkspace.agents.analytics.success", { rate: Math.round(numbers.success_rate * 100) })}</span> : null}
            {numbers.feedback && numbers.feedback.helpful_rate !== null ? (
              <span className={styles.meta} data-testid="agent-analytics-feedback">
                {t("mrnoteWorkspace.agents.analytics.helpful", { rate: Math.round(numbers.feedback.helpful_rate * 100), count: numbers.feedback.helpful + numbers.feedback.not_helpful })}
              </span>
            ) : null}
            <span className={styles.meta} title={t("mrnoteWorkspace.agents.analytics.models")}>
              {Object.entries(numbers.by_model).map(([model, count]) => `${model === "auto" ? t("mrnoteWorkspace.agents.analytics.auto") : model} × ${count}`).join(" · ")}
            </span>
          </section>
        ) : null}
        <section className={styles.recent}>
          <div className={styles.recentHead}>
            <h3>{t("mrnoteWorkspace.agents.home.recent")}</h3>
            <div className={styles.filters} role="tablist" aria-label={t("mrnoteWorkspace.agents.home.recent")}>
              {(["all", "chats", "automations", "attention"] as const).map((value) => (
                <button key={value} type="button" role="tab" aria-selected={filter === value} data-on={filter === value || undefined} onClick={() => setFilter(value)} data-testid={`agent-home-filter-${value}`}>
                  {t(`mrnoteWorkspace.agents.home.filter.${value}`)}
                </button>
              ))}
            </div>
            <span className={styles.grow} />
            {canEdit && running ? (
              <button type="button" className={styles.toolText} disabled={stopping} data-testid="agent-home-stop-all"
                onClick={() => { setStopping(true); void stopAllAgentRuns(agent.id).then(load).finally(() => setStopping(false)); }}>
                <Square size={11} aria-hidden />{t("mrnoteWorkspace.agents.home.stopAll")}
              </button>
            ) : null}
            <button type="button" className={styles.toolText} data-testid="agent-home-more" aria-haspopup="menu"
              onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setToolsMenu({ x: box.left, y: box.bottom + 4 }); }}>
              <MoreHorizontal size={13} aria-hidden />{t("mrnoteWorkspace.agents.more")}
            </button>
          </div>
          <div className={styles.list}>
            {runs === null ? <div className={styles.skeleton} aria-busy="true"><span /><span /></div> : null}
            {shownThreads.map((thread, index) => (
              <button key={thread.id} type="button" className={styles.thread} style={{ animationDelay: `${Math.min(index, 8) * 24}ms` }} onClick={() => onOpenThread(thread.id)} data-testid="agent-home-thread">
                <span className={styles.threadIcon} aria-hidden><MessageSquare size={14} /></span>
                <span className={styles.threadTitle}>{thread.title || t("mrnoteWorkspace.agents.untitledChat")}</span>
                <span className={styles.meta}>{thread.shared ? t("mrnoteWorkspace.agents.thread.shared") : t("mrnoteWorkspace.agents.thread.private")}{thread.mine === false ? ` · ${t("dashboard.sidebar.historyOthers")}` : ""} · {thread.updated_at ? new Date(thread.updated_at).toLocaleString() : ""}</span>
              </button>
            ))}
            {shownRuns.map((run, index) => <RunCard key={run.id} index={index} t={t} run={run} canDecide={agent.your_level === "owner"} onDecided={load} onFix={canEdit ? onFix : undefined} onOpenConversation={onOpenThread} />)}
            {runs !== null && shownThreads.length === 0 && shownRuns.length === 0 ? (
              <p className={styles.empty}>{filter === "attention" ? t("mrnoteWorkspace.agents.home.nothingWaits") : t("mrnoteWorkspace.agents.noRuns")}</p>
            ) : null}
          </div>
        </section>
        </>}
      </div>
      <OfficeDialogShell open={exporting !== null} title={t("mrnoteWorkspace.agents.export.title")} description={t("mrnoteWorkspace.agents.export.lead")}
        defaultActionLabel={t("mrnoteWorkspace.agents.export.download")} cancelActionLabel={t("mrnoteWorkspace.agents.close")}
        defaultActionDisabled={!exporting?.since || !exporting?.until || exporting.since > exporting.until}
        onDefaultAction={downloadConversations} onCancel={() => setExporting(null)} testIdPrefix="agent-export">
        <div className={styles.exportRange}>
          <label>{t("mrnoteWorkspace.agents.export.since")}
            <input type="date" value={exporting?.since ?? ""} max={exporting?.until} data-testid="agent-export-since"
              onChange={(event) => setExporting((held) => (held ? { ...held, since: event.target.value, failed: false } : held))} />
          </label>
          <label>{t("mrnoteWorkspace.agents.export.until")}
            <input type="date" value={exporting?.until ?? ""} min={exporting?.since} data-testid="agent-export-until"
              onChange={(event) => setExporting((held) => (held ? { ...held, until: event.target.value, failed: false } : held))} />
          </label>
        </div>
        {exporting?.failed ? <p role="alert" className={styles.meta}>{t("mrnoteWorkspace.agents.export.failed")}</p> : null}
      </OfficeDialogShell>
      {toolsMenu ? (
        <PointerContextMenu x={toolsMenu.x} y={toolsMenu.y} label={t("mrnoteWorkspace.agents.more")} onClose={() => setToolsMenu(null)} testId="agent-home-tools"
          entries={[
            { id: "refresh", label: t("mrnoteWorkspace.agents.home.refresh"), icon: <RefreshCw size={13} />, onSelect: load, testId: "agent-home-refresh" },
            { id: "export", label: t("mrnoteWorkspace.agents.home.export"), icon: <Download size={13} />, onSelect: exportCsv, disabled: !runs?.length, testId: "agent-home-export" },
            ...(canExport ? [{ id: "conversations", label: t("mrnoteWorkspace.agents.export.title"), icon: <MessageSquare size={13} />, onSelect: openExport, testId: "agent-export-conversations" }] : []),
            ...(canEdit ? [{ id: "batch", label: t("mrnoteWorkspace.agents.batch.open"), icon: <Rows3 size={13} />, onSelect: () => setBatching(true), testId: "agent-batch-open" }] : []),
          ] satisfies PointerContextMenuEntry[]} />
      ) : null}
      {batching ? <BatchDialog t={t} agent={agent} onClose={() => setBatching(false)} onStarted={() => { setBatching(false); load(); }} /> : null}
    </div>
  );
}
