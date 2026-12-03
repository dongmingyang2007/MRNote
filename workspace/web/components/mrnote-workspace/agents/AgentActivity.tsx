"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { withoutNextPrompt } from "@/components/console/chat-markdown-normalization";
import { AnswerEmbedContext } from "@/components/console/chat/AnswerEmbeds";
import MarkdownContent, { type MarkdownPageLinks } from "@/components/console/chat/MarkdownContent";
import { normalizeChatSources } from "@/components/console/chat/AITurnSources";
import { GlassButton } from "@/components/console/glass/GlassButton";
import { workTraceDescriptorOf } from "@/components/notebook/agent-v2/AgentWorkTrace";
import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import {
  AlertCircle, Bot, Brain, CalendarCheck, CheckCircle2, ChevronDown, Clock, Database, FileEdit, FilePlus, FileText, Globe, History, MessageSquare,
  MessageSquareText, Play, Redo2, Rows3, Search, Send, Sparkles, Table, Trash2, Undo2, XCircle, Zap,
} from "@/components/office-ribbon/icons/houseIcons";
import { useOpenAgentPage } from "./useOpenAgentPage";
import {
  agentOutputParts, agentRuns, decideRun, dismissAgentRun, DISMISSIBLE_RUN_STATUSES, followRun, grantName, redoAgentRun, startAgentBatch, stopAgentRun,
  undoAgentRun, readableTitle, runAgent, runNotRunForAllowance, type Agent, type AgentOutputPart, type AgentRunHint, type AgentProposal, type AgentRun, type AgentRunChangedDatabase, type AgentRunChangedPage, type AgentStep,
} from "@/lib/mrnote-workspace/agents";
import { useMenuPresence } from "@/lib/use-menu-presence";

import { CloudBrowserTakeover } from "./AgentCloudBrowser";
import type { T } from "./agentForm";
import styles from "./AgentActivity.module.css";
import { useOnScreenPoll } from "./useOnScreenPoll";
import { NumberField, Select } from "@/components/ui/FieldControls";

const TONE: Record<string, string> = { no_allowance: "warn", succeeded: "ok", unable: "warn", partial: "warn", declined: "muted", awaiting_approval: "ask", needs_user: "ask", failed: "bad", timeout: "bad", running: "run", queued: "run" };

const TRIGGER_ICON: Record<string, ReactNode> = {
  manual: <Play size={14} />, chat: <MessageSquare size={14} />, schedule: <Clock size={14} />, record_added: <Database size={14} />,
  record_updated: <Database size={14} />, record_removed: <Database size={14} />, comment: <MessageSquareText size={14} />,
  mention: <span className={styles.at}>@</span>, meeting_notes_finished: <CalendarCheck size={14} />, agent: <Bot size={14} />,
  webhook: <Zap size={14} />, batch: <Rows3 size={14} />,
  page_updated: <FileEdit size={14} />, page_in_folder: <FileText size={14} />, calendar_event_starting: <CalendarCheck size={14} />,
  automation: <Zap size={14} />, connector_event: <Zap size={14} />, calendar_event_changed: <CalendarCheck size={14} />,
};

const TOOL_ICON: Record<string, ReactNode> = {
  search: <Search size={13} />, read_page: <FileText size={13} />, query_database: <Table size={13} />, create_page: <FilePlus size={13} />,
  update_page: <FileEdit size={13} />, add_record: <Table size={13} />, update_record: <Table size={13} />, add_comment: <MessageSquareText size={13} />,
  notify: <Send size={13} />, web_search: <Globe size={13} />, fetch: <Globe size={13} />, call_agent: <Bot size={13} />, decline: <XCircle size={13} />,
  http_request: <Zap size={13} />, browser_open: <Globe size={13} />, browser_read: <Globe size={13} />, browser_click: <Globe size={13} />,
  browser_type: <Globe size={13} />, browser_press: <Globe size={13} />, browser_scroll: <Globe size={13} />,
  remember: <Brain size={13} />, forget: <Brain size={13} />,
  office_outline: <FileText size={13} />, office_buttons: <FileEdit size={13} />, office_button_card: <FileEdit size={13} />, office_press: <FileEdit size={13} />,
  sheet_read: <Table size={13} />, sheet_write: <Table size={13} />, delete_records: <Trash2 size={13} />,
};
const KNOWN_TOOLS = new Set(Object.keys(TOOL_ICON));

export function RunStatus({ t, status }: { t: T; status: string }) {
  return <span className={styles.status} data-tone={TONE[status] ?? "muted"}>{t(`mrnoteWorkspace.agents.status.${status}`)}</span>;
}

function toolName(t: T, name: string | undefined, common?: T): string {
  if (name && KNOWN_TOOLS.has(name)) return t(`mrnoteWorkspace.agents.tool.${name}`);
  if (!common) return name ?? "";
  const descriptor = workTraceDescriptorOf(name) ?? { action: "controlled", object: "content" };
  return common(`agentWorkTrace.action.${descriptor.action}`, { object: common(`agentWorkTrace.object.${descriptor.object}`) });
}

function useCommonT(): T {
  return useTranslations("common") as unknown as T;
}

/** An answer's source markers ([S1], ［S2］, [S3:B7]), and a space before them. */
const SOURCE_MARKERS = /\s?[[［]S\d{1,3}(?:[:：][^\]］\n]{1,60})?[\]］]/g;

/** The note a run said as an AI chat turn starts with: its record, not something to read (the run card links to the
 * conversation itself: 在 AI 窗口中打开). */
const TURN_NOTE = "said as an AI chat turn";

function Step({ t, step }: { t: T; step: AgentStep }) {
  const [open, setOpen] = useState(false);
  const common = useCommonT();
  if (step.kind === "note" && step.text === TURN_NOTE) return null;
  if (step.kind === "tool") {
    const failed = step.ok === false;
    return (
      <li className={styles.step} data-kind="tool" data-ok={failed ? "false" : undefined}>
        <span className={styles.stepDot} aria-hidden>{TOOL_ICON[step.name ?? ""] ?? <Sparkles size={13} />}</span>
        <div className={styles.stepBody}>
          <button type="button" className={styles.stepHead} aria-expanded={open} onClick={() => setOpen((held) => !held)}>
            <b title={step.name}>{toolName(t, step.name, common)}</b>
            {failed ? <XCircle size={13} className={styles.bad} aria-label={t("mrnoteWorkspace.agents.status.failed")} /> : <CheckCircle2 size={13} className={styles.ok} aria-hidden />}
            {step.approved ? <span className={styles.chip}>{t("mrnoteWorkspace.agents.approved")}</span> : null}
            <ChevronDown size={12} className={styles.chevron} data-open={open || undefined} aria-hidden />
          </button>
          {failed && step.result ? <div className={styles.stepError}>{step.result}</div> : null}
          {open ? (
            <div className={styles.stepDetail}>
              {step.args ? <><span>{t("mrnoteWorkspace.agents.stepInput")}</span><pre>{step.args}</pre></> : null}
              {step.result && !failed ? <><span>{t("mrnoteWorkspace.agents.stepOutput")}</span><pre>{step.result}</pre></> : null}
            </div>
          ) : null}
        </div>
      </li>
    );
  }
  if (step.kind === "row") {
    const tone = TONE[step.status ?? ""] ?? "muted";
    return (
      <li className={styles.step} data-kind="row">
        <span className={styles.stepDot} data-tone={tone} aria-hidden>{(step.index ?? 0) + 1}</span>
        <div className={styles.stepBody}>
          <div className={styles.stepHead}><RunStatus t={t} status={step.status ?? "succeeded"} /><span className={styles.thought}>{step.text}</span></div>
        </div>
      </li>
    );
  }
  if (step.kind === "model") {
    const text = step.text || (step.tools?.length ? t("mrnoteWorkspace.agents.calls", { tools: step.tools.map((name) => toolName(t, name, common)).join(", ") }) : "");
    if (!text) return null;
    return (
      <li className={styles.step} data-kind="model">
        <span className={styles.stepDot} aria-hidden><Sparkles size={13} /></span>
        <div className={styles.stepBody}><div className={styles.thought}>{text}</div></div>
      </li>
    );
  }
  return (
    <li className={styles.step} data-kind="note">
      <span className={styles.stepDot} aria-hidden><AlertCircle size={13} /></span>
      <div className={styles.stepBody}><div className={styles.thought}>{step.text}</div></div>
    </li>
  );
}

export function RunSteps({ t, run }: { t: T; run: AgentRun }) {
  return (
    <ol className={styles.timeline} data-testid="agent-steps">
      {(run.steps ?? []).map((step, index) => <Step key={index} t={t} step={step} />)}
    </ol>
  );
}

export function Proposals({ t, run, canDecide, canAllow = false, onDecided }: { t: T; run: AgentRun; canDecide: boolean; canAllow?: boolean; onDecided(run: AgentRun): void }) {
  const [busy, setBusy] = useState(false);
  if (run.status !== "awaiting_approval") return null;
  const decide = (accept: boolean, always = false) => { setBusy(true); void decideRun(run.id, accept, always).then(onDecided).finally(() => setBusy(false)); };
  const connected = run.proposals.some((proposal) => String(proposal.tool ?? "").startsWith("mcp_"));
  const trial = Boolean(run.trigger.dry_run);
  return (
    <div className={styles.proposals} data-testid="agent-proposals" data-trial={trial || undefined}>
      <strong>{trial ? t("mrnoteWorkspace.agents.dryRun.heading") : t("mrnoteWorkspace.agents.proposals")}</strong>
      <ul>
        {run.proposals.map((proposal, index) => (
          <li key={index}>
            {proposalHeadline(t, proposal)}
            {/* */}
            <ChangeDetails t={t} lines={proposalLines(t, proposal)} limit={proposal.tool === "delete_records" ? 30 : 8} />
          </li>
        ))}
      </ul>
      {canDecide && (
        <div className={styles.actions}>
          <GlassButton size="compact" variant="secondary" disabled={busy} onClick={() => decide(false)} data-testid="agent-reject">{trial ? t("mrnoteWorkspace.agents.dryRun.discard") : t("mrnoteWorkspace.agents.reject")}</GlassButton>
          {connected && canAllow && !trial ? (
            <GlassButton size="compact" variant="secondary" disabled={busy} onClick={() => decide(true, true)} data-testid="agent-approve-always">{t("mrnoteWorkspace.agents.connection.alwaysAllow")}</GlassButton>
          ) : null}
          <GlassButton size="compact" variant="primary" disabled={busy} onClick={() => decide(true)} data-testid="agent-approve">{trial ? t("mrnoteWorkspace.agents.dryRun.apply") : t("mrnoteWorkspace.agents.approve")}</GlassButton>
        </div>
      )}
    </div>
  );
}

function duration(run: AgentRun): string | null {
  const start = run.created_at ? Date.parse(run.created_at) : NaN;
  const end = run.finished_at ? Date.parse(run.finished_at) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const seconds = Math.round((end - start) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const REASONS = new Set(["changed_since", "gone", "no_version", "purged"]);

type Shown = string | number | boolean | null | undefined;
function shown(t: T, value: Shown): string {
  return value === null || value === undefined || value === "" ? t("mrnoteWorkspace.agents.undo.empty") : String(value);
}

/** A changed page's lines: its text added or rewritten, a comment, Office buttons, cells before -> after. */
function pageLines(t: T, page: AgentRunChangedPage): string[] {
  const sheets = new Set((page.cells ?? []).map((cell) => cell.sheet));
  return [
    ...(page.edits ?? []).map((edit) => `${t(`mrnoteWorkspace.agents.undo.edit.${edit.kind}`)} ${edit.text}`),
    ...(page.cells ?? []).map((cell) => `${sheets.size > 1 ? `${cell.sheet}!` : ""}${cell.cell}：${shown(t, cell.before)} → ${shown(t, cell.after)}`),
  ];
}

function rowLine(t: T, row: NonNullable<AgentRunChangedDatabase["rows"]>[number]): string {
  const name = row.label || t("mrnoteWorkspace.agents.undo.untitled");
  if (row.created) return `${t("mrnoteWorkspace.agents.undo.created")}：${name}`;
  if (row.deleted) return `${t("mrnoteWorkspace.agents.undo.trashed")}：${name}`;
  return `${name}：${row.diff.map((change) => `${change.prop} ${shown(t, change.before)} → ${shown(t, change.after)}`).join(" · ")}`;
}

const HEADLINED = new Set(["update_page", "add_comment", "office_press", "sheet_write", "update_record", "add_record", "create_page", "delete_records"]);

/** A proposal's headline in the reader's language, from what it would change (else the server's own words). */
function proposalHeadline(t: T, proposal: AgentProposal): string {
  const detail = proposal.detail;
  if (!detail || !HEADLINED.has(proposal.tool)) return proposal.summary;
  const kind = proposal.tool === "update_page" ? (detail.edits?.[0]?.kind === "replace" ? "update_page_replace" : "update_page") : proposal.tool;
  return t(`mrnoteWorkspace.agents.proposal.${kind}`, { title: detail.title || t("mrnoteWorkspace.agents.undo.untitled"), count: detail.deleted?.length ?? 0 });
}

/** What a proposed write would change: the same lines as a made change. */
function proposalLines(t: T, proposal: AgentProposal): string[] {
  const detail = proposal.detail;
  if (!detail) return [];
  if (detail.deleted) return detail.deleted.map((name) => `${t("mrnoteWorkspace.agents.undo.trashed")}：${name || t("mrnoteWorkspace.agents.undo.untitled")}`);
  if (detail.diff || detail.label !== undefined) {
    return [rowLine(t, { record_id: "", label: detail.label ?? "", created: Boolean(detail.created), diff: detail.diff ?? [] })];
  }
  return pageLines(t, { page_id: "", edits: detail.edits, cells: detail.cells });
}

function ChangeDetails({ t, lines, more = 0, limit = 8 }: { t: T; lines: string[]; more?: number; limit?: number }) {
  const cut = lines.slice(0, limit);
  const rest = lines.length - cut.length + Math.max(0, more);
  if (cut.length === 0) return null;
  return (
    <ul className={styles.changeDetails} data-testid="agent-run-change-details">
      {cut.map((line, index) => <li key={index}>{line}</li>)}
      {rest > 0 ? <li className={styles.changeMore}>{t("mrnoteWorkspace.agents.undo.more", { count: rest })}</li> : null}
    </ul>
  );
}

function RunChanges({ t, run, canUndo, onChanged }: { t: T; run: AgentRun; canUndo: boolean; onChanged(next: AgentRun): void }) {

  const openPage = useOpenAgentPage();
  const common = useCommonT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState(false);
  const changes = run.changes;
  const databases = changes?.databases ?? [];
  if (!changes || run.running || (changes.pages.length === 0 && databases.length === 0 && changes.kept.length === 0)) return null;
  const undone = changes.state === "undone";
  const act = (call: (id: string) => Promise<AgentRun>) => {
    setBusy(true);
    setFailed(false);
    void call(run.id).then(onChanged).catch(() => setFailed(true)).finally(() => setBusy(false));
  };
  const open = (page: AgentRunChangedPage) => {
    if (!page.notebook_id) return;
    openPage({ notebookId: page.notebook_id, pageId: page.page_id, title: page.title || t("mrnoteWorkspace.agents.undo.untitled"), pageType: page.page_type || "document" });
  };
  const reported = changes.pages.some((page) => page.status) || databases.some((group) => group.undone > 0 || group.kept.length > 0);
  const openDatabase = (group: (typeof databases)[number]) => {
    if (!group.notebook_id || !group.page_id) return;
    openPage({ notebookId: group.notebook_id, pageId: group.page_id, title: group.title || t("mrnoteWorkspace.agents.undo.untitled") });
  };
  return (
    <div className={styles.changes} data-testid="agent-run-changes" data-state={changes.state}>
      <div className={styles.changesHead}>
        <span>{undone ? t("mrnoteWorkspace.agents.undo.undoneSummary") : changes.pages.length > 0 ? t("mrnoteWorkspace.agents.undo.summary", { count: changes.pages.length }) : t("mrnoteWorkspace.agents.undo.summaryAll")}</span>
        <span className={styles.grow} />
        {changes.pages.some((page) => page.edits?.length || page.cells?.length) || databases.some((group) => group.rows?.length) ? (
          <button type="button" className={styles.linkButton} aria-expanded={details} onClick={() => setDetails((held) => !held)} data-testid="agent-run-details">
            {details ? t("mrnoteWorkspace.agents.undo.hideDetails") : t("mrnoteWorkspace.agents.undo.details")}
          </button>
        ) : null}
        {canUndo && (changes.pages.length > 0 || databases.length > 0) ? (
          <GlassButton size="compact" variant="secondary" disabled={busy} onClick={() => act(undone ? redoAgentRun : undoAgentRun)} data-testid={undone ? "agent-redo" : "agent-undo"}>
            {undone ? <Redo2 size={13} aria-hidden /> : <Undo2 size={13} aria-hidden />}{undone ? t("mrnoteWorkspace.agents.undo.redo") : t("mrnoteWorkspace.agents.undo.button")}
          </GlassButton>
        ) : null}
      </div>
      {failed ? <p className={styles.error}>{t("mrnoteWorkspace.agents.undo.failed")}</p> : null}
      {(reported || undone || details) && changes.pages.length > 0 ? (
        <ul className={styles.changeList}>
          {changes.pages.map((page) => (
            <li key={page.page_id} data-testid="agent-run-change" data-status={page.status ?? "applied"}>
              <span className={styles.changeIcon} aria-hidden>{page.created ? <FilePlus size={13} /> : page.page_type === "spreadsheet" ? <Table size={13} /> : <FileText size={13} />}</span>
              <span className={styles.changeTitle}>{page.title || t("mrnoteWorkspace.agents.undo.untitled")}{page.created ? <span className={styles.changeTag}>{t("mrnoteWorkspace.agents.undo.created")}</span> : null}</span>
              {page.status === "undone" ? <span className={styles.changeState} data-tone="ok">{t("mrnoteWorkspace.agents.undo.status.undone")}</span> : null}
              {page.status === "kept" ? (
                <>
                  <span className={styles.changeState} data-tone="warn">{t(`mrnoteWorkspace.agents.undo.reason.${REASONS.has(page.reason ?? "") ? page.reason : "other"}`)}</span>
                  {page.reason !== "gone" ? (
                    <button type="button" className={styles.linkButton} onClick={() => open(page)} title={t("mrnoteWorkspace.agents.undo.viewVersionsHint")} data-testid="agent-run-change-versions">
                      <History size={12} aria-hidden /> {t("mrnoteWorkspace.agents.undo.viewVersions")}
                    </button>
                  ) : null}
                </>
              ) : null}
              {details ? <ChangeDetails t={t} lines={pageLines(t, page)} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {databases.length > 0 ? (
        <ul className={styles.changeList}>
          {databases.map((group) => (
            <li key={group.database_id} className={styles.changeGroup} data-testid="agent-run-change-database">
              <span className={styles.changeGroupHead}>
                <span className={styles.changeIcon} aria-hidden><Database size={13} /></span>
                <span className={styles.changeTitle}>
                  {group.title || t("mrnoteWorkspace.agents.undo.untitled")}
                  <span className={styles.changeTag}>
                    {[group.updated ? t("mrnoteWorkspace.agents.undo.rowsChanged", { count: group.updated }) : null, group.created ? t("mrnoteWorkspace.agents.undo.rowsMade", { count: group.created }) : null,
                      group.deleted ? t("mrnoteWorkspace.agents.undo.rowsDeleted", { count: group.deleted }) : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {group.undone > 0 ? <span className={styles.changeState} data-tone="ok">{t("mrnoteWorkspace.agents.undo.rowsUndone", { count: group.undone })}</span> : null}
              </span>
              {details ? <ChangeDetails t={t} lines={(group.rows ?? []).map((row) => rowLine(t, row))} more={group.updated + group.created + (group.deleted ?? 0) - (group.rows?.length ?? 0)} /> : null}
              {group.kept.map((row) => (
                <span key={row.record_id} className={styles.changeRow} data-testid="agent-run-change-row" data-status="kept">
                  <span className={styles.changeTitle}>{row.label || t("mrnoteWorkspace.agents.undo.untitled")}</span>
                  <span className={styles.changeState} data-tone="warn">{t(`mrnoteWorkspace.agents.undo.reason.${REASONS.has(row.reason ?? "") ? row.reason : "other"}`)}</span>
                  {row.reason !== "gone" ? (
                    <button type="button" className={styles.linkButton} onClick={() => openDatabase(group)} data-testid="agent-run-change-open-database">
                      <Database size={12} aria-hidden /> {t("mrnoteWorkspace.agents.undo.openDatabase")}
                    </button>
                  ) : null}
                </span>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
      {changes.kept.length > 0 || changes.outside.length > 0 ? (
        <p className={styles.changeNote}>
          {t("mrnoteWorkspace.agents.undo.kept")} {[...changes.kept.map((item) => item.summary), ...changes.outside.map((name) => toolName(t, name, common))].join("; ")}
        </p>
      ) : null}
    </div>
  );
}

function RunHints({ t, run, onFix, onRetry }: { t: T; run: AgentRun; onFix?(hint: AgentRunHint): void; onRetry?(): void }) {
  const hints = useMemo(() => run.hints ?? [], [run.hints]);
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let live = true;
    for (const hint of hints) {
      if (hint.kind !== "grant" || hint.id in titles) continue;
      void readableTitle(hint.type, hint.id).then((title) => { if (live) setTitles((held) => ({ ...held, [hint.id]: title })); });
    }
    return () => { live = false; };
  }, [hints, titles]);
  if (hints.length === 0 || run.running) return null;
  const text = (hint: AgentRunHint): string => {
    if (hint.kind === "grant") return t(`mrnoteWorkspace.agents.hint.grant.${hint.type}.${hint.level}`, { title: titles[hint.id] || t("mrnoteWorkspace.agents.hint.someItem") });

    if (hint.kind === "unreachable") {
      return hint.title ? t(`mrnoteWorkspace.agents.hint.unreachable.${hint.reason}`, { title: grantName(t, { id: hint.id, title: hint.title, type: hint.type, elsewhere: hint.elsewhere, notebook_title: hint.notebook_title }) })
        : t("mrnoteWorkspace.agents.hint.unreachableHidden");
    }
    if (hint.kind === "trusted") return t("mrnoteWorkspace.agents.hint.trusted", { domain: hint.domain });
    if (hint.kind === "limits") return t(`mrnoteWorkspace.agents.hint.limits.${hint.which}`);
    return t(`mrnoteWorkspace.agents.hint.${hint.kind}`);
  };
  return (
    <div className={styles.hints} data-testid="agent-run-hints">
      <strong>{t("mrnoteWorkspace.agents.hint.title")}</strong>
      <ul>
        {hints.map((hint, index) => (
          <li key={index} data-testid="agent-run-hint" data-kind={hint.kind}>
            <span>{text(hint)}</span>
            {hint.kind === "retry" ? (
              onRetry ? <button type="button" className={styles.linkButton} onClick={onRetry} data-testid="agent-run-hint-retry">{t("mrnoteWorkspace.agents.hint.retryButton")}</button> : null
            ) : onFix && hint.kind !== "unreachable" && !(hint.kind === "grant" && titles[hint.id] === null) ? (
              <button type="button" className={styles.linkButton} onClick={() => onFix(hint)} data-testid="agent-run-hint-fix">{t("mrnoteWorkspace.agents.hint.fix")}</button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunAnswer({ run, open }: { run: AgentRun; open: boolean }) {
  const openPage = useOpenAgentPage();
  const parts = useMemo(() => agentOutputParts(run.output), [run.output]);
  const text = useMemo(() => withoutNextPrompt(parts.map((part) => (typeof part === "string" ? part : part.title)).join("")), [parts]);
  const sources = useMemo(() => normalizeChatSources(run.sources ?? []), [run.sources]);
  const embeds = useMemo(() => ({ conversationId: run.conversation_id ?? null, messageId: run.answer_message_id ?? null }), [run.conversation_id, run.answer_message_id]);
  const pageLinks = useMemo<MarkdownPageLinks | undefined>(() => {
    const chips = parts.filter((part): part is Exclude<AgentOutputPart, string> => typeof part !== "string");
    if (!chips.length) return undefined;
    return {
      links: chips.map((chip) => ({ key: chip.pageId, title: chip.title })),
      onOpen: (link) => {
        const chip = chips.find((item) => item.pageId === link.key);
        if (chip) openPage({ notebookId: chip.notebookId, pageId: chip.pageId, title: chip.title });
      },
    };
  }, [parts, openPage]);
  return (
    <div className={`ai-panel-msg ai-panel-msg-assistant ${styles.answer}`} data-open={open || undefined} data-testid="agent-run-answer">
      <AnswerEmbedContext.Provider value={embeds}>
        {/* */}
        <MarkdownContent text={sources.length ? text : text.replace(SOURCE_MARKERS, "")} className="ai-panel-msg-content chat-markdown"
          unwrapWholeReplyFence sourceMarkers={sources.length > 0} sources={sources} pageLinks={pageLinks} />
      </AnswerEmbedContext.Provider>
    </div>
  );
}

export function RunCard({ t, run, canDecide, onDecided, index, onFix, onOpenConversation }: {
  t: T; run: AgentRun; canDecide: boolean; onDecided(): void; index: number; onFix?(hint: AgentRunHint): void;
  /** B35: a run said as an AI chat turn opens in the AI window, its conversation (the same component as a chat) */
  onOpenConversation?(conversationId: string): void;
}) {
  const [open, setOpen] = useState(false);
  const presence = useMenuPresence(open);
  const [detail, setDetail] = useState<AgentRun | null>(null);
  const [takeover, setTakeover] = useState(false);
  useEffect(() => (open || run.running ? followRun(run.id, setDetail) : undefined), [open, run.id, run.running]);

  // stopped with it, and the card stayed 「运行中 · 工具调用：1 次」 over a finished run)
  const shown = detail && !(detail.running && !run.running) ? detail : run;
  const kind = String(run.trigger.type ?? "manual");
  // not run because its person's allowance is used up: said as its state, not as an error (AGENT-UNIFY S3)
  const notRun = runNotRunForAllowance(shown);
  const took = duration(shown);
  const tools = (shown.steps ?? []).filter((step) => step.kind === "tool").length;
  const total = kind === "batch" ? Number(shown.trigger.total ?? 0) : 0;
  const rowsDone = kind === "batch" ? (shown.steps ?? []).filter((step) => step.kind === "row").length : 0;
  return (
    <article className={styles.run} data-testid="agent-run" data-status={shown.status} style={{ animationDelay: `${Math.min(index, 8) * 24}ms` }}>
      <button type="button" className={styles.runHead} onClick={() => setOpen((held) => !held)} aria-expanded={open}>
        <span className={styles.runIcon} data-tone={TONE[shown.status] ?? "muted"} aria-hidden>{TRIGGER_ICON[kind] ?? <Play size={14} />}</span>
        <span className={styles.runTitle}>
          <b>{run.trigger.dry_run ? t("mrnoteWorkspace.agents.dryRun.label") : t(`mrnoteWorkspace.agents.runTrigger.${kind in TRIGGER_ICON ? kind : "manual"}`)}</b>
          {kind === "chat" && run.trigger.message ? <span className={styles.runQuote}>“{String(run.trigger.message).slice(0, 80)}”</span> : null}
        </span>
        <RunStatus t={t} status={notRun ? "no_allowance" : shown.status} />
        <ChevronDown size={13} className={styles.chevron} data-open={open || undefined} aria-hidden />
      </button>
      <div className={styles.meta}>
        <span>{run.created_at ? new Date(run.created_at).toLocaleString() : ""}</span>
        {took ? <span>{t("mrnoteWorkspace.agents.took", { time: took })}</span> : null}
        {shown.steps ? <span>{t("mrnoteWorkspace.agents.toolCount", { count: tools })}</span> : null}
        {run.conversation_id && onOpenConversation ? (
          <button type="button" className={styles.linkButton} onClick={() => onOpenConversation(String(run.conversation_id))} data-testid="agent-run-open-conversation">
            {t("mrnoteWorkspace.agents.openConversation")}
          </button>
        ) : null}
        {/* B36: what its people said of its answers */}
        {run.feedback && run.feedback.helpful + run.feedback.not_helpful > 0 ? (
          <span data-testid="agent-run-feedback">{t("mrnoteWorkspace.agents.feedback.counts", { helpful: run.feedback.helpful, notHelpful: run.feedback.not_helpful })}</span>
        ) : null}
      </div>
      {kind === "batch" && total > 0 ? (
        <div className={styles.progress} data-testid="agent-batch-progress">
          <div className={styles.progressBar}><span style={{ width: `${Math.round((rowsDone / total) * 100)}%` }} /></div>
          <span>{t("mrnoteWorkspace.agents.batch.progress", { done: rowsDone, total })}</span>
          {shown.running && canDecide ? (
            <button type="button" className={styles.linkButton} onClick={() => void stopAgentRun(shown.id).then(setDetail).catch(() => undefined)} data-testid="agent-batch-stop">
              {t("mrnoteWorkspace.agents.batch.stop")}
            </button>
          ) : null}
        </div>
      ) : null}
      {shown.output ? <RunAnswer run={shown} open={open} /> : null}
      {shown.error && !notRun ? <p className={styles.error}>{shown.error === "no_ai_access" ? t("mrnoteWorkspace.agents.error.no_ai_access") : t("mrnoteWorkspace.agents.runError", { error: shown.error })}</p> : null}
      <Proposals t={t} run={shown} canDecide={canDecide} canAllow={canDecide} onDecided={(next) => { setDetail(next); onDecided(); }} />
      <RunChanges t={t} run={shown} canUndo={canDecide} onChanged={(next) => { setDetail(next); onDecided(); }} />
      {canDecide && DISMISSIBLE_RUN_STATUSES.has(shown.status) && !shown.dismissed ? (
        // 「需要你处理」 counts it until it is ignored or handled (or a later run of its kind succeeds)
        <div className={styles.dismiss} data-testid="agent-run-dismiss">
          {(["ignored", "handled"] as const).map((how) => (
            <button key={how} type="button" className={styles.linkButton} data-testid={`agent-run-dismiss-${how}`}
              onClick={() => void dismissAgentRun(shown.id, how).then((next) => { setDetail(next); onDecided(); }).catch(() => undefined)}>
              {t(how === "ignored" ? "mrnoteWorkspace.agents.home.ignore" : "mrnoteWorkspace.agents.home.handled")}
            </button>
          ))}
        </div>
      ) : null}
      <RunHints t={t} run={shown} onFix={canDecide ? onFix : undefined}
        onRetry={canDecide ? () => void runAgent(shown.agent_id, kind === "chat" ? String(shown.trigger.message ?? "") || undefined : undefined).then(onDecided).catch(() => undefined) : undefined} />
      {shown.status === "needs_user" && canDecide ? (
        <div className={styles.actions}>
          <GlassButton size="compact" variant="primary" onClick={() => setTakeover(true)} data-testid="agent-takeover">{t("mrnoteWorkspace.agents.browser.takeover")}</GlassButton>
        </div>
      ) : null}
      {takeover ? <CloudBrowserTakeover t={t} open onClose={() => setTakeover(false)} /> : null}
      {presence.mounted ? <div className={styles.disclosure} data-state={presence.state}><RunSteps t={t} run={shown} /></div> : null}
    </article>
  );
}

export function BatchDialog({ t, agent, onClose, onStarted }: { t: T; agent: Agent; onClose(): void; onStarted(run: AgentRun): void }) {
  const databases = agent.access.filter((grant) => grant.type === "database" && grant.available !== false);
  const [databaseId, setDatabaseId] = useState(databases[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [limit, setLimit] = useState(agent.options?.max_batch_rows ?? 50);
  const [property, setProperty] = useState("");
  const [contains, setContains] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    setError(null);
    void startAgentBatch(agent.id, {
      database_id: databaseId, message: message.trim(), limit,
      ...(property.trim() && contains.trim() ? { filter: { [property.trim()]: contains.trim() } } : {}),
    }).then(onStarted).catch((failure) => { setError((failure as { message?: string })?.message || t("mrnoteWorkspace.agents.runFailed")); setBusy(false); });
  };
  return (
    <OfficeDialogShell open title={t("mrnoteWorkspace.agents.batch.title")} description={t("mrnoteWorkspace.agents.batch.lead")}
      defaultActionLabel={t("mrnoteWorkspace.agents.batch.start")} cancelActionLabel={t("mrnoteWorkspace.agents.close")}
      defaultActionDisabled={busy || !databaseId} busy={busy} busyActionLabel={t("mrnoteWorkspace.agents.connection.connecting")}
      onDefaultAction={start} onCancel={onClose} testIdPrefix="agent-batch">
      {databases.length === 0 ? <p className={od.hint}>{t("mrnoteWorkspace.agents.batch.noDatabase")}</p> : (
        <>
          <div className={od.field}>
            <label className={od.label} htmlFor="agent-batch-db">{t("mrnoteWorkspace.agents.database")}</label>
            <Select id="agent-batch-db" value={databaseId} onChange={(event) => setDatabaseId(event.target.value)} data-testid="agent-batch-database">
              {databases.map((grant) => <option key={grant.id} value={grant.id}>{grantName(t, grant)}</option>)}
            </Select>
          </div>
          <div className={od.field}>
            <label className={od.label} htmlFor="agent-batch-message">{t("mrnoteWorkspace.agents.batch.message")}</label>
            <textarea id="agent-batch-message" rows={3} value={message} placeholder={t("mrnoteWorkspace.agents.batch.messagePlaceholder")} onChange={(event) => setMessage(event.target.value)} data-testid="agent-batch-message" />
          </div>
          <div className={od.row}>
            <div className={od.field}>
              <label className={od.label} htmlFor="agent-batch-property">{t("mrnoteWorkspace.agents.batch.onlyWhere")}</label>
              <input id="agent-batch-property" type="text" value={property} placeholder={t("mrnoteWorkspace.agents.property")} onChange={(event) => setProperty(event.target.value)} />
            </div>
            <div className={od.field}>
              <label className={od.label} htmlFor="agent-batch-contains">{t("mrnoteWorkspace.agents.batch.contains")}</label>
              <input id="agent-batch-contains" type="text" value={contains} onChange={(event) => setContains(event.target.value)} />
            </div>
            <div className={od.field}>
              <label className={od.label} htmlFor="agent-batch-limit">{t("mrnoteWorkspace.agents.batch.limit")}</label>
              <NumberField id="agent-batch-limit" min={1} max={agent.options?.max_batch_rows ?? 50} value={limit}
                onChange={(event) => setLimit(Math.max(1, Math.min(agent.options?.max_batch_rows ?? 50, Math.round(Number(event.target.value) || 1))))} />
            </div>
          </div>
        </>
      )}
      {error ? <p className={od.error} role="alert">{error}</p> : null}
    </OfficeDialogShell>
  );
}

export function AgentActivity({ t, agent }: { t: T; agent: Agent }) {
  const [runs, setRuns] = useState<AgentRun[] | null>(null);
  const [batching, setBatching] = useState(false);
  const activityRef = useRef<HTMLDivElement | null>(null);
  const loadRuns = useCallback(() => agentRuns(agent.id).then(setRuns).catch(() => setRuns([])), [agent.id]);

  const load = useOnScreenPoll(activityRef, loadRuns, { busy: (runs ?? []).some((run) => run.running) });
  const summary = useMemo(() => {
    const done = (runs ?? []).filter((run) => !run.running);

    return { count: done.length, ok: done.filter((run) => run.status === "succeeded" || run.status === "declined").length };
  }, [runs]);
  return (
    <div ref={activityRef} className={styles.activity} data-testid="agent-activity">
      <div className={styles.toolbar}>
        <button type="button" className={styles.toolbarButton} onClick={() => setBatching(true)} data-testid="agent-batch-open">
          <Rows3 size={13} aria-hidden /><span>{t("mrnoteWorkspace.agents.batch.open")}</span>
        </button>
      </div>
      {batching ? <BatchDialog t={t} agent={agent} onClose={() => setBatching(false)} onStarted={() => { setBatching(false); load(); }} /> : null}
      {runs && runs.length > 0 ? (
        <div className={styles.summary}>
          <span><History size={13} aria-hidden />{t("mrnoteWorkspace.agents.runsCount", { count: summary.count })}</span>
          <span><CheckCircle2 size={13} aria-hidden />{t("mrnoteWorkspace.agents.runsOk", { count: summary.ok })}</span>
        </div>
      ) : null}
      {runs === null ? <div className={styles.skeleton} aria-busy="true"><span /><span /><span /></div>
        : runs.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyMark} aria-hidden><History size={20} /></span>
            <p>{t("mrnoteWorkspace.agents.noRuns")}</p>
          </div>
        )
        : runs.map((run, index) => <RunCard key={run.id} index={index} t={t} run={run} canDecide={agent.your_level === "owner"} onDecided={load} />)}
    </div>
  );
}

