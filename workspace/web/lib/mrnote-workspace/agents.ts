
import { apiDelete, apiFetchRaw, apiGet, apiPatch, apiPost, apiPut } from "@/lib/api";
import { withInterfaceLocale } from "@/i18n/locales";
import type { AgentConnection } from "@/lib/mrnote-workspace/connectors";

export type AgentTriggerType = "schedule" | "record_added" | "record_updated" | "record_removed" | "comment" | "mention" | "meeting_notes_finished" | "webhook"
  | "page_updated" | "page_in_folder" | "calendar_event_starting" | "connector_event" | "calendar_event_changed";
export const AGENT_TRIGGER_TYPES: readonly AgentTriggerType[] = ["schedule", "record_added", "record_updated", "record_removed", "comment", "mention", "meeting_notes_finished", "webhook",
  "page_updated", "page_in_folder", "calendar_event_starting", "connector_event", "calendar_event_changed"];
/** AGENT-UNIFY S3: a page saved (once quiet), a page filed into a folder, a calendar event about to start. */
export const PAGE_UPDATE_QUIET_SECONDS: readonly number[] = [30, 60, 120, 300, 900, 3600];
export const DATABASE_TRIGGER_TYPES: readonly AgentTriggerType[] = ["record_added", "record_updated", "record_removed"];

export interface AgentTrigger {
  type: AgentTriggerType;
  every?: "day" | "weekday" | "week" | "month" | "year" | "custom";
  at?: string;
  tz?: string;
  weekday?: number;
  day?: number;
  /** B5: a yearly schedule's month (1-12) */
  month?: number;
  /** B5: a custom schedule repeats every `interval` days (1-365), weeks (1-52, on `weekday`) or months (1-12, on `day`),
   *  counted from `from` (YYYY-MM-DD; the day it was set when left out) */
  interval?: number;
  unit?: "day" | "week" | "month";
  from?: string;
  database_id?: string;

  provider?: "slack" | "github" | "linear";
  /** B12: a calendar event created / updated / cancelled (all three when left out), by location or organizer words too */
  changes?: ("created" | "updated" | "cancelled")[];
  location?: string;
  organizer?: string;
  event?: string;
  emoji?: string;
  replies?: boolean;
  /** B16: a database trigger watching only the rows this view shows */
  view_id?: string;
  /** B16: only a row whose values, or a comment whose words, say this (any case) */
  keyword?: string;
  property_id?: string;
  to?: string;
  page_id?: string;
  /** page_updated: run once the page has been quiet this long (30-3600 s; default 120) */
  debounce_seconds?: number;
  /** page_in_folder: the folder of the agent's notebook */
  folder_id?: string;
  /** page_in_folder: a folder not there yet, made in the agent's notebook when it is saved (the setup assistant's) */
  folder_name?: string;
  /** calendar_event_starting: how long before the event (1-1440 minutes), an optional title filter */
  minutes_before?: number;

  meetings_only?: boolean;
  match?: string;
  /** Who turned it on (written by the server; runs nobody started are billed to them). */
  enabled_by?: string;
}

export interface AgentGrant {
  /** B18: "comment" on a page only (it reads it and answers in its comment threads) */
  /** B17: "notebook" -- the notebook's (workspace's) pages shared with all its members */

  type: "page" | "database" | "notebook"; id: string; level: "read" | "comment" | "edit" | "create"; title?: string | null; available?: boolean;
  /** B47: the people using the agent may read it through the agent even where they cannot themselves (read only; set
   *  by someone with full access to it, the server's ``through_by``; void once they lose it). */
  through?: boolean; through_by?: string | null;
  /** B19: the viewer has full access to it (said to those who may change the agent): only then may it be raised to edit */
  full?: boolean;
  /** B25: the viewer cannot open it themselves: listed without its title */
  hidden?: boolean;
  /** The viewer gave it and can no longer open it (left or was removed from its workspace): named, and said so. */
  lost?: boolean;

  elsewhere?: boolean; notebook_id?: string; notebook_title?: string; page_id?: string;

  namesake_here?: { type: "page" | "database"; id: string; title: string };
}

/** What a grant names, where it is: another workspace's name after its own (「招聘看板 · coord uipdf 0c172a」). */
type GrantNamed = Pick<AgentGrant, "title" | "id" | "hidden"> & Partial<Pick<AgentGrant, "type" | "elsewhere" | "notebook_title">>;

export const grantName = (t: (key: string) => string, grant: GrantNamed): string =>
  grant.hidden ? t("mrnoteWorkspace.agents.grantHidden")
    // B17: a notebook's grant is its shared pages, said so
    : grant.type === "notebook" ? `${grant.title ?? grant.id} · ${t("mrnoteWorkspace.agents.grantType.notebook")}`
      : grant.elsewhere && grant.notebook_title ? `${grant.title ?? grant.id} · ${grant.notebook_title}` : grant.title ?? grant.id;

/** Where a grant opens: its notebook (the agent's own when it is not elsewhere) and its page; null for a notebook's
 * grant, a hidden one, or one that is gone. */
export function grantOpenTarget(grant: Pick<AgentGrant, "type" | "id" | "hidden" | "available" | "notebook_id" | "page_id" | "elsewhere">, home: string | null | undefined): { notebookId: string; pageId: string } | null {
  if (grant.hidden || grant.available === false || grant.type === "notebook") return null;
  const pageId = grant.type === "page" ? grant.id : grant.page_id;
  const notebookId = grant.elsewhere ? grant.notebook_id : home ?? grant.notebook_id;
  return pageId && notebookId ? { notebookId, pageId } : null;
}

export interface AgentOptions {
  trusted_domains: string[];
  allow_all_urls: boolean;
  share_transcripts: boolean;

  http_auto?: boolean;
  max_steps: number;
  max_minutes: number;

  max_batch_rows?: number;
  callable_agents?: string[];

  connections?: AgentConnection[];

  browser_sites?: string[];
  /** The maker's first-party accounts it uses, by provider id (google, slack, github, atlassian, linear, microsoft). */
  accounts?: string[];

  lend?: AgentLend;
}

export interface AgentLend { accounts?: string[]; connections?: string[]; browser_sites?: string[] }

export const DEFAULT_AGENT_OPTIONS: AgentOptions = { trusted_domains: [], allow_all_urls: false, share_transcripts: false, http_auto: false, max_steps: 25, max_minutes: 10, max_batch_rows: 50 };

export interface Agent {
  id: string;
  name: string;
  icon: string;
  description: string;
  instructions: string;
  model: string | null;
  web_access: boolean;
  memory_enabled: boolean;
  /** auto: no approval; external (a new agent's default): what leaves MR Office waits; ask: every write waits */
  approval_mode: "auto" | "external" | "ask";
  triggers: AgentTrigger[];
  access: AgentGrant[];
  enabled: boolean;
  /** Older servers leave it out: the defaults. */
  options?: AgentOptions;
  failures: number;
  last_error: string | null;
  version: number;
  next_run_at: string | null;
  last_run_at: string | null;
  created_by: string;
  your_level: "owner" | "full" | "edit" | "use" | null;
  /** The notebook it lives in (its folders are what a folder trigger may watch). */
  notebook_id?: string | null;
  /** The workspace it lives in: its conversations run in its notebook there, whichever sidebar opened it. */
  workspace_id?: string | null;
}

export function agentChatHome(
  agent: Pick<Agent, "notebook_id" | "workspace_id">,
  window: { notebookId: string; workspaceId: string | null },
): { notebookId: string; workspaceId: string | null; own: boolean } {
  if (agent.notebook_id && agent.workspace_id) return { notebookId: agent.notebook_id, workspaceId: agent.workspace_id, own: true };
  return { notebookId: window.notebookId, workspaceId: window.workspaceId, own: false };
}

export interface AgentStep {
  at: string; kind: "model" | "tool" | "note" | "row"; text?: string; tools?: string[]; name?: string; args?: string; ok?: boolean; result?: string; approved?: boolean;

  index?: number; record_id?: string; run_id?: string; status?: string; machine_seconds?: number;
}
/** A write waiting for approval; `detail`: what it would change (the same shapes as a run's change list). */
export interface AgentProposal {
  tool: string; args: Record<string, unknown>; summary: string;
  detail?: {
    title?: string; label?: string; created?: boolean;
    edits?: { kind: "append" | "replace" | "comment" | "buttons"; text: string }[];
    cells?: { sheet: string; cell: string; before: string | number | boolean | null; after: string | number | boolean | null }[];
    diff?: { prop: string; before: string | null; after: string | null }[];
    /** delete_records: the names of the rows it would move to the trash */
    deleted?: string[];
  };
}

export interface AgentRun {
  id: string;
  agent_id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "declined" | "timeout" | "awaiting_approval" | "needs_user" | "stopping" | "unable" | "partial";
  trigger: Record<string, unknown> & { type?: string; message?: string };
  output: string;
  error: string | null;
  cost_cny: number;
  tokens: number;
  created_at: string | null;
  finished_at: string | null;
  proposals: AgentProposal[];
  /** B36: its conversation's answers rated, when any were */
  feedback?: { helpful: number; not_helpful: number };
  running: boolean;
  steps?: AgentStep[];
  /** What the run changed inside MR Office, for "Undo this run" (null: nothing it can take back). */
  changes?: AgentRunChanges | null;

  hints?: AgentRunHint[];
  /** An unattended run said as an AI chat turn (AGENT-UNIFY S3): its conversation, and the person it ran for. */
  conversation_id?: string | null;
  run_as?: string;
  /** Its answer's sources, in citation order (the chat answer's own): what the answer's [S<n>] chips name. */
  sources?: unknown[];
  /** The answer's saved message (its embeds are found by it). */
  answer_message_id?: string | null;
  /** Taken off 「需要你处理」 by one of its editors: ignored, or handled by them. */
  dismissed?: "ignored" | "handled" | null;
}

/** The ends of a run its editors may take off 「需要你处理」 (an approval or a sign-in is decided instead). */
export const DISMISSIBLE_RUN_STATUSES: ReadonlySet<string> = new Set(["failed", "timeout", "unable", "partial"]);
const ATTENTION_STATUSES: ReadonlySet<string> = new Set(["awaiting_approval", "needs_user", "failed", "timeout", "unable", "partial"]);

export function runsNeedingYou(runs: readonly AgentRun[]): AgentRun[] {
  const succeededAt = new Map<string, number>();
  for (const run of runs) {
    if (run.status !== "succeeded" || !run.created_at) continue;
    const kind = String(run.trigger.type ?? "manual");
    succeededAt.set(kind, Math.max(succeededAt.get(kind) ?? 0, Date.parse(run.created_at)));
  }
  return runs.filter((run) => {
    if (!ATTENTION_STATUSES.has(run.status)) return false;
    if (!DISMISSIBLE_RUN_STATUSES.has(run.status)) return true;
    if (run.dismissed) return false;
    const later = succeededAt.get(String(run.trigger.type ?? "manual"));
    return !(later && run.created_at && later > Date.parse(run.created_at));
  });
}
export const dismissAgentRun = (runId: string, how: "ignored" | "handled") => apiPost<AgentRun>(`${BASE}/runs/${runId}/dismiss`, { how });

/** A run that was not run because its person's AI allowance is used up (AGENT-UNIFY S3). */
export const runNotRunForAllowance = (run: Pick<AgentRun, "status" | "error">) => run.status === "failed" && run.error === "no_allowance";

export interface AgentFolder { id: string; name: string; parent_id: string | null }
/** The folders of a notebook, as the caller may see them. */
export const notebookFolders = (notebookId: string) =>
  apiGet<{ folders: AgentFolder[] }>(`/api/v1/notebooks/${notebookId}/folders`).then((answer) => answer.folders ?? []);

export type AgentRunHint =
  | { kind: "grant"; type: "page" | "database" | "notebook"; id: string; level: "read" | "comment" | "edit" }
  | { kind: "web" } | { kind: "memory" } | { kind: "retry" }
  | { kind: "trusted"; domain: string }
  | { kind: "limits"; which: "steps" | "time" }

  | { kind: "unreachable"; type: "page" | "database" | "notebook"; id: string; reason: "no_access" | "trashed";
      /** named only to a viewer who may know it (who gave it, or may open it), with its workspace when elsewhere */
      title?: string; elsewhere?: boolean; notebook_title?: string };

/** A page's or database's title as the caller may read it (null: not theirs to see). */
export const readableTitle = (type: "page" | "database" | "notebook", id: string) =>
  apiGet<{ title?: string }>(type === "page" ? `/api/v1/pages/${id}` : type === "notebook" ? `/api/v1/notebooks/${id}` : `/api/v1/databases/${id}`)
    .then((answer) => answer.title ?? "").catch(() => null);

/** A page a run changed: `status` after an undo or redo -- "undone", or "kept" with the `reason`. */
export interface AgentRunChangedPage {
  page_id: string; notebook_id?: string; title?: string; page_type?: string; created?: boolean; no_version?: boolean;
  status?: "undone" | "kept"; reason?: string;
  /** what the run did to the page: a document's added / rewritten text, a comment, Office buttons */
  edits?: { kind: "append" | "replace" | "comment" | "buttons"; text: string }[];
  /** a workbook's written cells, before -> after (null: empty) */
  cells?: { sheet: string; cell: string; before: string | number | boolean | null; after: string | number | boolean | null }[];
}
/** One property of a row, before -> after (null: empty). */
export interface AgentRunRowDiff { prop: string; before: string | null; after: string | null }
/** A native database's rows a run changed: how many changed and made, and after an undo / redo the rows it left. */
export interface AgentRunChangedDatabase {
  database_id: string; title: string; page_id?: string | null; notebook_id?: string | null;
  updated: number; created: number; deleted?: number; undone: number; kept: { record_id: string; label: string; reason?: string }[];
  /** the first rows changed or made, each with what changed */
  rows?: { record_id: string; label: string; created: boolean; deleted?: boolean; diff: AgentRunRowDiff[]; status?: string }[];
}
export interface AgentRunChanges {
  state: "applied" | "undone"; pages: AgentRunChangedPage[]; databases?: AgentRunChangedDatabase[];
  /** writes undo cannot take back (a native database's rows), and what was sent or called outside MR Office */
  kept: { tool: string; summary: string }[]; outside: string[]; at?: string | null;
}

export interface AgentDraft {
  name: string; icon: string; description: string; instructions: string; triggers: AgentTrigger[];
  access: AgentGrant[]; unresolved_access: string[]; web_access: boolean;
  /** #27: on when its instructions read or keep notes across runs */
  memory_enabled?: boolean;
  /** #46/#47: the person's agents it may call */
  callable_agents?: { id: string; name: string }[];
}

export interface GrantOption {
  type: "page" | "database" | "notebook"; id: string; title: string; page_type?: string; notebook_id?: string; full?: boolean;

  elsewhere?: boolean; notebook_title?: string; page_id?: string;
}

const BASE = "/api/v1/mrnote-workspace/agents";

/** Said on window whenever an agent is made, changed or deleted (the sidebar's list reloads). */
export const AGENTS_CHANGED_EVENT = "mrai:mrnote-workspace:agents-changed";

export type AgentInput = Partial<Pick<Agent, "name" | "icon" | "description" | "instructions" | "model" | "web_access" | "memory_enabled" | "approval_mode" | "triggers" | "enabled">> & {
  access?: Pick<AgentGrant, "type" | "id" | "level">[];
  notebook_id?: string;
  options?: Partial<AgentOptions>;
  /** The version the editor started from: saving over a newer one is refused (409 `agent_changed`). */
  base_version?: number;
};

/** The caller's agents and those shared with them; with `notebookId`, also the agents that notebook holds which
 * were shared with them from another workspace (a member of a shared notebook sends their own workspace). */
export const listAgents = (notebookId?: string) =>
  apiGet<{ agents: Agent[] }>(notebookId ? `${BASE}?notebook_id=${encodeURIComponent(notebookId)}` : BASE).then((answer) => answer.agents);
export const getAgent = (id: string) => apiGet<Agent>(`${BASE}/${id}`);

export const createAgent = (input: AgentInput) => apiPost<Agent>(BASE, withInterfaceLocale(input));
export const updateAgent = (id: string, input: AgentInput) => apiPatch<Agent>(`${BASE}/${id}`, withInterfaceLocale(input));

export const deleteAgent = (id: string) => apiDelete<{ deleted: boolean; purge_at?: string | null }>(`${BASE}/${id}`);
/** "Recently deleted": an agent deleted in the last 30 days the caller may restore. */
export interface DeletedAgent { id: string; name: string; icon: string; notebook_id: string | null; deleted_at: string; purge_at: string | null; can_restore: boolean }
export const listDeletedAgents = (notebookId?: string) =>
  apiGet<{ agents: DeletedAgent[] }>(`${BASE}/deleted${notebookId ? `?notebook_id=${encodeURIComponent(notebookId)}` : ""}`).then((answer) => answer.agents);
/** Back, and off: no trigger fires until a person turns it on. */
export const restoreAgent = (id: string) => apiPost<Agent>(`${BASE}/${id}/restore`, {});
export const draftAgent = (description: string) => apiPost<AgentDraft>(`${BASE}/draft`, { description });
/** `notebookId`: the agent's own workspace -- its pages come first, and another workspace's say which one. */
export const grantOptions = (q: string, notebookId?: string | null) =>
  apiGet<{ options: GrantOption[] }>(`${BASE}/grant-options?q=${encodeURIComponent(q)}${notebookId ? `&notebook_id=${encodeURIComponent(notebookId)}` : ""}`).then((answer) => answer.options);

export const trialRunAgent = (id: string) => apiPost<AgentRun>(`${BASE}/${id}/run`, withInterfaceLocale({ dry_run: true }));
/** "Run now" (an unattended run said as an AI chat turn as the presser, AGENT-UNIFY S3); a message: what to do. */
export const runAgent = (id: string, message?: string) => apiPost<AgentRun>(`${BASE}/${id}/run`, withInterfaceLocale(message ? { message } : {}));

/** A page a run's answer names, as the server wrote it: `[[page|<notebook>|<page>|<title>]]` (never a raw id). */
export type AgentOutputPart = string | { notebookId: string; pageId: string; title: string };
const PAGE_CHIP = /\[\[page\|([^|\]]+)\|([^|\]]+)\|([^\]]*)\]\]/g;
export function agentOutputParts(text: string): AgentOutputPart[] {
  const parts: AgentOutputPart[] = [];
  let at = 0;
  for (const match of text.matchAll(PAGE_CHIP)) {
    if (match.index > at) parts.push(text.slice(at, match.index));
    parts.push({ notebookId: match[1], pageId: match[2], title: match[3] });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}
/** The answer as plain text: each page chip as its title (CSV export). */
export const agentOutputText = (text: string) => text.replace(PAGE_CHIP, (_all, _nb, _page, title: string) => title);
export const duplicateAgent = (id: string) => apiPost<Agent>(`${BASE}/${id}/duplicate`, {});

/** An agent's conversations (AGENT-UNIFY S1/S4): AI chat conversations carrying the agent -- the caller's own, the
 *  shared ones, and (an editor) everyone's; ``mine`` false: someone else's (read only unless shared). */
export interface AgentConversation {
  id: string; title: string; notebook_id: string | null; created_at: string | null; updated_at: string | null;
  shared?: boolean; mine?: boolean; unattended?: boolean; created_by?: string | null;
}

export const transferAgentOwner = (id: string, userId: string) => apiPost<Agent>(`${BASE}/${id}/owner`, { user_id: userId });

/** B43: an embedded agent's card -- whoever may read its notebook sees it; `can_use` says whether they may talk to it. */
export interface AgentCard { id: string; name: string; icon: string; notebook_id: string | null; can_use: boolean }
export const agentCard = (id: string, signal?: AbortSignal) => apiGet<AgentCard>(`${BASE}/${id}/card`, { signal });

/** B36: a person's word on an AI answer (any AI chat conversation's). */
export interface MessageFeedback { rating: "helpful" | "not_helpful"; note?: string | null }
export const conversationFeedback = (conversationId: string) =>
  apiGet<{ feedback: Record<string, MessageFeedback> }>(`${BASE}/message-feedback?conversation_id=${encodeURIComponent(conversationId)}`).then((answer) => answer.feedback);
/** null takes it back. */
export const setMessageFeedback = (messageId: string, rating: MessageFeedback["rating"] | null, note?: string) =>
  apiPut<{ feedback: MessageFeedback | null }>(`${BASE}/message-feedback`, { message_id: messageId, rating, ...(note ? { note } : {}) }).then((answer) => answer.feedback);

/** B29: an agent given a page, as the page's share sheet lists it. */
export interface PageAgent { id: string; name: string; icon: string; level: "read" | "comment" | "edit"; inherited: boolean; removable: boolean }
export const agentsOnPage = (pageId: string) => apiGet<{ agents: PageAgent[] }>(`${BASE}/on-page/${pageId}`).then((answer) => answer.agents);
export const takeAgentOffPage = (pageId: string, agentId: string) =>
  apiDelete<{ agents: PageAgent[] }>(`${BASE}/on-page/${pageId}/${agentId}`).then((answer) => answer.agents);

/** B42: its conversations last changed in a date range (YYYY-MM-DD, both included) as CSV, for those with full access. */
export async function exportAgentConversations(id: string, since: string, until: string): Promise<Blob> {
  const answer = await apiFetchRaw(`${BASE}/${id}/conversations/export?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`, { method: "GET" });
  if (!answer.ok) throw new Error(`export ${answer.status}`);
  return answer.blob();
}

/** B39: its runs counted (never what they cost). */
export interface AgentAnalytics {
  days: number; runs: number; finished: number; succeeded: number; success_rate: number | null;
  /** B36: its answers' feedback */
  feedback?: { helpful: number; not_helpful: number; helpful_rate: number | null };
  by_status: Record<string, number>; by_trigger: Record<string, number>; by_model: Record<string, number>; by_day: { day: string; runs: number }[];
}
export const agentAnalytics = (id: string, days = 30) => apiGet<AgentAnalytics>(`${BASE}/${id}/analytics?days=${days}`);

export const shareAgentConversation = (id: string, conversationId: string, shared: boolean) =>
  apiPatch<AgentConversation>(`${BASE}/${id}/conversations/${conversationId}`, { shared });
export const agentConversations = (id: string, signal?: AbortSignal) =>
  apiGet<{ conversations: AgentConversation[] }>(`${BASE}/${id}/conversations`, signal ? { signal } : undefined).then((answer) => answer.conversations);
export const startAgentConversation = (id: string, signal?: AbortSignal) =>
  apiPost<AgentConversation>(`${BASE}/${id}/conversations`, {}, signal ? { signal } : undefined);
/** A new thread's id (the server takes [A-Za-z0-9_-]{8,64}). */
export function newThreadId(): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `t-${random}`;
}
export const agentRuns = (id: string) => apiGet<{ runs: AgentRun[] }>(`${BASE}/${id}/runs`).then((answer) => answer.runs);
export const agentRun = (runId: string) => apiGet<AgentRun>(`${BASE}/runs/${runId}`);
/** B32: ``alwaysAllow`` -- approve, and let its connected tools run without asking from now on. */
export const decideRun = (runId: string, accept: boolean, alwaysAllow = false) =>
  apiPost<AgentRun>(`${BASE}/runs/${runId}/approve`, { accept, ...(accept && alwaysAllow ? { always_allow: true } : {}) });
export interface AgentVersion {
  version: number;
  config: Partial<Agent>;
  created_at: string | null;
  /** Who saved it, by the name members see. */
  author?: { id: string; name: string; email: string } | null;
}
export const agentVersions = (id: string) => apiGet<{ versions: AgentVersion[] }>(`${BASE}/${id}/versions`).then((answer) => answer.versions);
export const restoreAgentVersion = (id: string, version: number) => apiPost<Agent>(`${BASE}/${id}/versions/${version}/restore`, {});
export const agentShares = (id: string) => apiGet<{ shares: { user_id: string; level: "full" | "edit" | "use"; name: string; email?: string }[] }>(`${BASE}/${id}/shares`).then((answer) => answer.shares);
export const setAgentShares = (id: string, shares: { user_id: string; level: "full" | "edit" | "use" }[]) =>
  apiPut<{ shares: { user_id: string; level: "full" | "edit" | "use"; name: string }[] }>(`${BASE}/${id}/shares`, { shares }).then((answer) => answer.shares);
export const workspaceMembers = () => apiGet<{ items: { user_id: string; display_name: string; email: string; is_self: boolean }[] }>("/api/v1/workspaces/me/members").then((answer) => answer.items);

/** Tell the agents a comment was posted on a page (a comment trigger, an @mention). Fire and forget. */
export function tellAgentsOfComment(pageId: string, threadId: string | null, text: string): void {
  if (process.env.NEXT_PUBLIC_MRNOTE_WORKSPACE !== "1" || !text.trim()) return;
  void apiPost(`${BASE}/events/comment`, { page_id: pageId, thread_id: threadId, text: text.slice(0, 4000) }).catch(() => undefined);
}

/** Follow a run until it ends (every second); each answer is handed to `onRun`. Returns a stop function. */
export function followRun(runId: string, onRun: (run: AgentRun) => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = async () => {
    if (stopped) return;
    try {
      const run = await agentRun(runId);
      if (stopped) return;
      onRun(run);
      if (!run.running) return;
    } catch { /* the next tick asks again */ }
    timer = setTimeout(() => void tick(), 1000);
  };
  void tick();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

const pageLanguage = (locale?: string) => locale ?? (typeof document !== "undefined" ? document.documentElement.lang || undefined : undefined);
const inMonth = (month: number, day: number) => new Date(Date.UTC(2001, Math.min(12, Math.max(1, month)) - 1, day));
/** B5: "14 March" in the page's language (the browser's own month names; the year is not said). */
export const monthDay = (month: number, day: number, locale?: string): string =>
  inMonth(month, day).toLocaleDateString(pageLanguage(locale), { month: "long", day: "numeric", timeZone: "UTC" });
/** B5: "March" in the page's language. */
export const monthName = (month: number, locale?: string): string =>
  inMonth(month, 1).toLocaleDateString(pageLanguage(locale), { month: "long", timeZone: "UTC" });

/** B16: a trigger's filters said after it ("· in one view · says “bug”"). */
function filtered(t: (key: string, values?: Record<string, string | number>) => string, trigger: AgentTrigger, words: string): string {
  return [words, ...(trigger.view_id ? [t("mrnoteWorkspace.agents.trigger.inView")] : []), ...(trigger.keyword ? [t("mrnoteWorkspace.agents.trigger.saying", { keyword: trigger.keyword })] : [])].join(" · ");
}

/** A trigger as words, for the agent's page (the caller's catalogue does the words). */
export function triggerSummary(trigger: AgentTrigger, t: (key: string, values?: Record<string, string | number>) => string, databases: ReadonlyMap<string, string>,
  pages?: ReadonlyMap<string, string>, folders?: ReadonlyMap<string, string>): string {
  switch (trigger.type) {
    case "schedule": {
      const at = trigger.at ?? "09:00";
      if (trigger.every === "week") return t("mrnoteWorkspace.agents.trigger.weekly", { day: t(`mrnoteWorkspace.agents.weekday.${trigger.weekday ?? 0}`), at });
      if (trigger.every === "month") return t("mrnoteWorkspace.agents.trigger.monthly", { day: trigger.day ?? 1, at });
      if (trigger.every === "weekday") return t("mrnoteWorkspace.agents.trigger.weekdays", { at });
      if (trigger.every === "year") return t("mrnoteWorkspace.agents.trigger.yearly", { date: monthDay(trigger.month ?? 1, trigger.day ?? 1), at });
      if (trigger.every === "custom") {
        // every 1 day / week / month is said as the plain daily / weekly / monthly repeat (the every* words hold for N >= 2)
        const n = trigger.interval ?? 1;
        const weekday = t(`mrnoteWorkspace.agents.weekday.${trigger.weekday ?? 0}`);
        if (trigger.unit === "week") return n === 1 ? t("mrnoteWorkspace.agents.trigger.weekly", { day: weekday, at }) : t("mrnoteWorkspace.agents.trigger.everyWeeks", { n, day: weekday, at });
        if (trigger.unit === "month") return n === 1 ? t("mrnoteWorkspace.agents.trigger.monthly", { day: trigger.day ?? 1, at }) : t("mrnoteWorkspace.agents.trigger.everyMonths", { n, day: trigger.day ?? 1, at });
        return n === 1 ? t("mrnoteWorkspace.agents.trigger.daily", { at }) : t("mrnoteWorkspace.agents.trigger.everyDays", { n, at });
      }
      return t("mrnoteWorkspace.agents.trigger.daily", { at });
    }
    case "record_added": case "record_updated": case "record_removed":
      return filtered(t, trigger, t(`mrnoteWorkspace.agents.trigger.${trigger.type}`, { database: databases.get(trigger.database_id ?? "") ?? "?" }));
    case "comment":
      return filtered(t, trigger, t("mrnoteWorkspace.agents.trigger.comment"));
    case "page_updated": {
      const target = trigger.database_id ? databases.get(trigger.database_id) : trigger.page_id ? (pages?.get(trigger.page_id) ?? null) : null;
      return t("mrnoteWorkspace.agents.trigger.page_updated", { target: target ?? "?" });
    }
    case "page_in_folder":
      return t("mrnoteWorkspace.agents.trigger.page_in_folder", { folder: (trigger.folder_id && folders?.get(trigger.folder_id)) || trigger.folder_name || "?" });
    case "calendar_event_changed": {
      const changes = (trigger.changes ?? ["created", "updated", "cancelled"]).map((change) => t(`mrnoteWorkspace.agents.calendarChange.${change}`)).join(" / ");
      return [t("mrnoteWorkspace.agents.trigger.calendar_event_changed", { changes }), ...[trigger.match, trigger.location, trigger.organizer].filter((word): word is string => Boolean(word))].join(" · ");
    }
    case "connector_event": {
      const app = t(`mrnoteWorkspace.agents.connector.provider.${trigger.provider ?? "slack"}`);
      const what = trigger.event ? t(`mrnoteWorkspace.agents.connector.on.${trigger.provider ?? "slack"}.${trigger.event}`) : t("mrnoteWorkspace.agents.connector.anyEvent");
      return [t("mrnoteWorkspace.agents.trigger.connector_event", { app, event: what }), ...(trigger.match ? [trigger.match] : []), ...(trigger.emoji ? [`:${trigger.emoji}:`] : []),
        ...(trigger.replies ? [t("mrnoteWorkspace.agents.connector.replies")] : [])].join(" · ");
    }
    case "calendar_event_starting":
      return trigger.match
        ? t("mrnoteWorkspace.agents.trigger.calendar_event_starting_match", { minutes: trigger.minutes_before ?? 15, match: trigger.match })
        : t("mrnoteWorkspace.agents.trigger.calendar_event_starting", { minutes: trigger.minutes_before ?? 15 });
    default:
      return t(`mrnoteWorkspace.agents.trigger.${trigger.type}`);
  }
}

export interface DraftMessage { role: "user" | "assistant"; content: string }
/** A drafting question as the server says it: the shared AI question field (choices, a number's bounds, a text field's
 * placeholder, its default, and `when` -- shown only for another field's answer). */
export interface DraftQuestion {
  id: string; label: string; type: "single" | "multi" | "select" | "number" | "text"; options: string[];
  default?: string | number | string[] | null; min?: number | null; max?: number | null; step?: number | null; placeholder?: string | null;
  when?: Record<string, string> | null;
}
/** `error` "no_reply": the model answered nothing twice; the draft comes back as it was sent (#48). */
export interface DraftTurn { reply: string; questions: DraftQuestion[]; draft: AgentDraft; error?: string }

/** A question's choice as words: a string, or an object's label / text / value / name (never "[object Object]"). */
export function optionText(option: unknown): string {
  if (option && typeof option === "object") {
    for (const key of ["label", "text", "value", "name", "title"]) {
      const value = (option as Record<string, unknown>)[key];
      if ((typeof value === "string" || typeof value === "number") && String(value).trim()) return String(value).trim();
    }
    return "";
  }
  return typeof option === "string" || typeof option === "number" ? String(option).trim() : "";
}

/** One turn of drafting: nothing is saved or granted on the server (Create does that). Choices come back as words. */
export const draftTurn = (messages: readonly DraftMessage[], draft: Partial<AgentDraft>, signal?: AbortSignal) =>
  apiPost<DraftTurn>(`${BASE}/draft/turn`, { messages, draft }, signal ? { signal } : undefined).then((turn) => ({
    ...turn,
    questions: (turn.questions ?? []).map((question) => ({
      ...question,
      options: ((question.options ?? []) as unknown[]).map(optionText).filter(Boolean),
    })),
  }));

export const AGENT_TEMPLATES = [
  { id: "qa", icon: "💡" },
  { id: "assign", icon: "📋" },
  { id: "status", icon: "📝" },
  { id: "feedback", icon: "🧭" },
  { id: "kb", icon: "📚" },
  { id: "onboarding", icon: "👋" },
  { id: "meeting", icon: "🤝" },
] as const;
export type AgentTemplateId = (typeof AGENT_TEMPLATES)[number]["id"];

/** The configuration a draft turns into on Create (only the grants the person reviewed, by id). */
export function draftAsInput(draft: Partial<AgentDraft> & { model?: string | null }, notebookId?: string): AgentInput {
  return {
    name: draft.name?.trim() || undefined, icon: draft.icon ?? "", description: draft.description ?? "", instructions: draft.instructions ?? "",
    triggers: draft.triggers ?? [], web_access: Boolean(draft.web_access), model: draft.model ?? null,
    access: (draft.access ?? []).filter((grant) => grant.id).map(({ type, id, level, through, through_by }) => ({ type, id, level, ...(through || through_by ? { through: true } : {}) })),
    ...(notebookId ? { notebook_id: notebookId } : {}),
  };
}

/** The configuration sections a drafting turn changed (they glow once in the panel): web access is in Access. */
export function changedSections<F extends object>(before: F, after: F): Set<string> {
  const changed = new Set<string>();
  for (const key of ["name", "icon", "description", "instructions", "triggers", "access", "web_access"]) {
    if (JSON.stringify((before as Record<string, unknown>)[key]) !== JSON.stringify((after as Record<string, unknown>)[key])) changed.add(key === "web_access" ? "access" : key);
  }
  return changed;
}

export const startAgentBatch = (id: string, input: { database_id: string; filter?: Record<string, string>; limit?: number; message?: string }) =>
  apiPost<AgentRun>(`${BASE}/${id}/batch`, input);
export const stopAgentRun = (runId: string) => apiPost<AgentRun>(`${BASE}/runs/${runId}/stop`, {});
/** Undo this run: each page it changed back to its version from just before (a page changed since is left). */
export const undoAgentRun = (runId: string) => apiPost<AgentRun>(`${BASE}/runs/${runId}/undo`, {});
/** Make an undone run's changes again. */
export const redoAgentRun = (runId: string) => apiPost<AgentRun>(`${BASE}/runs/${runId}/redo`, {});

export interface AgentMemoryNote { id: string; text: string; run_id: string | null; written_by: string | null; updated_at: string | null }
export const agentMemory = (id: string) => apiGet<{ enabled: boolean; summary?: string; notes: AgentMemoryNote[] }>(`${BASE}/${id}/memory`);
/** B40: the summary of its memory, set by its editors. */
export const setAgentMemorySummary = (id: string, text: string) => apiPut<{ summary: string }>(`${BASE}/${id}/memory/summary`, { text });
export const addAgentMemory = (id: string, text: string) => apiPost<AgentMemoryNote>(`${BASE}/${id}/memory`, { text });
export const updateAgentMemory = (id: string, noteId: string, text: string) => apiPatch<AgentMemoryNote>(`${BASE}/${id}/memory/${noteId}`, { text });
export const deleteAgentMemory = (id: string, noteId: string) => apiDelete<{ deleted: boolean }>(`${BASE}/${id}/memory/${noteId}`);

export const agentSkills = () => apiGet<{ skills: { name: string; description: string }[] }>(`${BASE}/skills`).then((answer) => answer.skills);
/** Stop every run of the agent: queued ones at once, running ones at their next step. */
export const stopAllAgentRuns = (id: string) => apiPost<{ stopped: number }>(`${BASE}/${id}/stop-all`, {});
