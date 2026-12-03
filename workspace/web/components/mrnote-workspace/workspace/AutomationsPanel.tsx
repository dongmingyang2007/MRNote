"use client";


















/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { connectorApp } from "@/lib/mrnote-workspace/connectors";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { getDatabase } from "@/lib/databases/api";
import type { DatabaseOut, DatabaseProperty, FilterCondition } from "@/lib/databases/types";
import { ConditionList, usableFilter } from "@/components/databases/menus";
import { useDbT } from "@/components/databases/ui";
import { listAgents, type Agent } from "@/lib/mrnote-workspace/agents";
import { PeopleContext, useDatabasePeople } from "@/components/databases/cells";

import ActionListEditor, { ACTIONS, ROW_ACTIONS, ValueInput, freshAction, without, type AutomationAction } from "./ActionListEditor";
import styles from "./AutomationsDialog.module.css";
import dbStyles from "@/components/databases/Database.module.css";
import { NumberField, Select, Switch, TimeField } from "@/components/ui/FieldControls";

export type { AutomationAction } from "./ActionListEditor";

export interface AutomationTrigger {
  readonly type: string;
  readonly property_id?: string;
  readonly to?: unknown;
   
  readonly op?: string;
  readonly value?: unknown;
  readonly every?: string;
  readonly at?: string;
  readonly tz?: string;
  readonly weekday?: number;
  readonly day?: number;
  /** A schedule's first and last day (YYYY-MM-DD, in its own zone; DESIGN-13 3.2 A1). */
  readonly start_date?: string;
  readonly end_date?: string;
  readonly triggers?: AutomationTrigger[];
  readonly scope_view_id?: string;
  /** Extra conditions, all true (DESIGN-13 3.2), on the outermost trigger: the views' own filter conditions. */
  readonly conditions?: FilterCondition[];
}


export interface Automation {
  readonly id: string;
  readonly kind: "automation" | "button";
  readonly name: string;
  readonly trigger: AutomationTrigger;
  readonly actions: AutomationAction[];
  readonly enabled: boolean;
  readonly paused?: boolean;
  readonly failures: number;
  readonly last_error: string | null;
  readonly last_run_at: string | null;
  readonly scope_view_id?: string | null;
   
  readonly attention?: { readonly option_gone: readonly OptionGone[] } | null;
}

/** An option an action named, gone: the action's place, the column's name and the option's name as it was. */
export interface OptionGone { readonly code: "option_gone"; readonly action: number; readonly property_id: string; readonly column: string; readonly option: string }

interface AutomationPreview {
  readonly actions: ReadonlyArray<{ index: number; type: string; database?: string; columns?: string[]; matched?: number | null; many?: boolean; gone?: boolean;
    /** a "Run commands" / "Run macro" step run on the workbook as it is now (DESIGN-13 3.2 A3) */
    commands?: { cells?: number; fields?: string[]; refused?: ReadonlyArray<{ command: string; code: string; detail?: string }>; error?: string; message?: string } }>;
  readonly next_run_at: string | null;
}

interface AutomationRun {
  id: string; status: string; started_at: string | null; undoable?: boolean;
  detail: { error?: string | null; error_code?: string | null; error_details?: { provider?: string } | null; warnings?: readonly OptionGone[]; undone?: boolean; kept?: readonly unknown[];
    rolled_back?: { undone?: number; kept?: readonly unknown[]; error?: string } | null } | null;
}

const BASE = "/api/v1/mrnote-workspace/automations";
const SIMPLE_TRIGGERS = ["record_added", "property_edited", "schedule"] as const;
const EDIT_KINDS = ["any", "set_to", "is_empty", "is_not_empty", "contains", "starts_with", "added", "removed"] as const;
const MULTI_VALUED = new Set(["multi_select", "person", "relation"]);

type T = ReturnType<typeof useTranslations>;

interface Draft {
  readonly id: string | null;
  readonly name: string;
  readonly mode: "any" | "all";
  readonly triggers: AutomationTrigger[];
  readonly scope: string;
  readonly conditions: FilterCondition[];
  readonly actions: AutomationAction[];
}

/** An automation as the editor holds it: a list of simple triggers and how they combine. */
export function draftOf(automation: Automation | null): Draft {
  if (!automation) return { id: null, name: "", mode: "any", triggers: [{ type: "record_added" }], scope: "", conditions: [], actions: [{ type: "set_property", values: {} }] };
  const { trigger } = automation;
  const combined = trigger.type === "any" || trigger.type === "all";
  return {
    id: automation.id,
    name: automation.name,
    mode: trigger.type === "all" ? "all" : "any",
    triggers: combined ? [...(trigger.triggers ?? [])] : [without({ ...trigger, scope_view_id: undefined }, "conditions") as AutomationTrigger],
    scope: trigger.scope_view_id ?? automation.scope_view_id ?? "",
    conditions: [...(trigger.conditions ?? [])],
    actions: automation.actions.map((action) => ({ ...action })),
  };
}

/** The trigger the server keeps (CONTRACTS 13 `/automations`): one trigger alone, or `any` / `all` of several. */
/** The editor's marks: each action naming a gone option, what to tell the person there (until it is saved again). */
function attentionOf(automation: Automation | null, t: T): Record<number, string> {
  const out: Record<number, string> = {};
  for (const item of automation?.attention?.option_gone ?? []) {
    out[item.action] = t("mrnoteWorkspace.workspace.auto.attention.action", { column: item.column, option: item.option });
  }
  return out;
}

/**
 * The draft with new triggers. A schedule starts from no record, so it has no "edit this record's property" (the action
 * list does not offer it): an action of that kind turns into the first kind a schedule runs, "add a record" -- left as it
 * was, the type menu would show another kind than the one saved, and every scheduled run would fail on it.
 */
export function withTriggers(draft: Draft, triggers: AutomationTrigger[], databaseId: string): Draft {
  if (!triggers.some((trigger) => trigger.type === "schedule")) return { ...draft, triggers };
  return { ...draft, triggers, actions: draft.actions.map((action) => ((ROW_ACTIONS as readonly string[]).includes(action.type) ? freshAction("add_record", databaseId) : action)) };
}

export function triggerOf(draft: Draft): AutomationTrigger {
  const clean = draft.triggers.map((trigger) => without(without(trigger, "scope_view_id"), "conditions") as AutomationTrigger);
  const base: AutomationTrigger = clean.length === 1 ? clean[0] : { type: draft.mode, triggers: clean };
  if (base.type === "schedule") return base;
  // only the conditions complete enough to hold (a half-typed one is left out, as a view's filter leaves it)
  const conditions = (draft.conditions ?? []).filter((condition) => usableFilter(condition) !== null);
  return { ...base, ...(draft.scope ? { scope_view_id: draft.scope } : {}), ...(conditions.length ? { conditions } : {}) };
}

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function when(iso: string | null, locale?: string): string {
  if (!iso) return "";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export function describe(automation: Automation, t: T, viewName?: string | null): string {
  const kindOf = (trigger: AutomationTrigger): string =>
    automation.kind === "button" ? t("mrnoteWorkspace.workspace.auto.trigger.button") : t(`mrnoteWorkspace.workspace.auto.trigger.${trigger.type}` as never);
  const trigger = automation.trigger;
  const head = trigger.type === "any" || trigger.type === "all"
    ? (trigger.triggers ?? []).map(kindOf).join(trigger.type === "all" ? " & " : " / ")
    : kindOf(trigger);
  const actions = automation.actions.map((action) => t(`mrnoteWorkspace.workspace.auto.action.${action.type}` as never)).join(" · ");
  return `${head}${viewName ? ` (${viewName})` : ""} → ${actions}`;
}

// ── one trigger, one action ────────────────────────────────────────────────────────────────────────────

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

function weekdayName(index: number, locale?: string): string {
  
  return new Date(Date.UTC(2024, 0, 1 + index)).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" });
}

function TriggerEditor({ trigger, onChange, properties, people, t, locale, alone }: {
  readonly trigger: AutomationTrigger;
  readonly onChange: (trigger: AutomationTrigger) => void;
  readonly properties: readonly DatabaseProperty[];
  readonly people: ReadonlyArray<{ id: string; name: string }>;
  readonly t: T;
  readonly locale?: string;
  readonly alone: boolean;
}) {
  const kinds = alone ? SIMPLE_TRIGGERS : SIMPLE_TRIGGERS.filter((kind) => kind !== "schedule");
  const edited = properties.find((prop) => prop.id === trigger.property_id) ?? properties[0];
  return (
    <div className={styles.stack} data-testid="automation-trigger">
      <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.when")} value={trigger.type}
        onChange={(event) => {
          const type = event.target.value;
          onChange(type === "property_edited" ? { type, property_id: properties[0]?.id ?? "title" }
            : type === "schedule" ? { type, every: "week", at: "09:00", tz: timeZone(), weekday: 0 } : { type });
        }}>
        {kinds.map((kind) => <option key={kind} value={kind}>{t(`mrnoteWorkspace.workspace.auto.trigger.${kind}` as never)}</option>)}
      </Select>
      {trigger.type === "property_edited" ? (
        <div className={styles.row}>
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.property")} value={trigger.property_id ?? ""}
            onChange={(event) => onChange({ type: "property_edited", property_id: event.target.value })}>
            {properties.map((prop) => <option key={prop.id} value={prop.id}>{prop.name}</option>)}
          </Select>
          {
}
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.editKind")} data-testid="automation-trigger-kind"
            value={trigger.op ?? ("to" in trigger ? "set_to" : "any")}
            onChange={(event) => {
              const kind = event.target.value;
              const base = { type: "property_edited", property_id: trigger.property_id };
              onChange(kind === "any" ? base : kind === "set_to" ? { ...base, to: "" }
                : kind === "is_empty" || kind === "is_not_empty" ? { ...base, op: kind } : { ...base, op: kind, value: "" });
            }}>
            {EDIT_KINDS.filter((kind) => (kind !== "added" && kind !== "removed") || MULTI_VALUED.has(edited?.type ?? "")).map((kind) => (
              <option key={kind} value={kind}>{t(`mrnoteWorkspace.workspace.auto.edit.${kind}` as never)}</option>
            ))}
          </Select>
          {"to" in trigger ? (
            <ValueInput property={edited} value={trigger.to} people={people} t={t} insertables={[]} onChange={(to) => onChange({ ...trigger, to })} />
          ) : trigger.op && trigger.op !== "is_empty" && trigger.op !== "is_not_empty" ? (
            <ValueInput property={edited} value={trigger.value} people={people} t={t} insertables={[]} onChange={(value) => onChange({ ...trigger, value })} />
          ) : null}
        </div>
      ) : null}
      {trigger.type === "schedule" ? (
        <div className={styles.row}>
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.every")} value={trigger.every ?? "week"}
            onChange={(event) => onChange({ ...trigger, every: event.target.value, weekday: trigger.weekday ?? 0, day: trigger.day ?? 1 })}>
            <option value="day">{t("mrnoteWorkspace.workspace.auto.day")}</option>
            <option value="week">{t("mrnoteWorkspace.workspace.auto.week")}</option>
            <option value="month">{t("mrnoteWorkspace.workspace.auto.month")}</option>
          </Select>
          {trigger.every === "week" ? (
            <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.week")} value={trigger.weekday ?? 0}
              onChange={(event) => onChange({ ...trigger, weekday: Number(event.target.value) })}>
              {WEEKDAYS.map((day) => <option key={day} value={day}>{weekdayName(day, locale)}</option>)}
            </Select>
          ) : null}
          {trigger.every === "month" ? (
            <NumberField className={styles.input} min={1} max={28} aria-label={t("mrnoteWorkspace.workspace.auto.month")} value={trigger.day ?? 1}
              onChange={(event) => onChange({ ...trigger, day: Math.min(28, Math.max(1, Number(event.target.value) || 1)) })} />
          ) : null}
          <TimeField className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.at")} value={trigger.at ?? "09:00"}
            onChange={(event) => onChange({ ...trigger, at: event.target.value || "09:00", tz: trigger.tz ?? timeZone() })} />
        </div>
      ) : null}
      {trigger.type === "schedule" ? (
        
        <div className={styles.row} data-testid="automation-schedule-bounds">
          <label className={styles.row}>
            <span>{t("mrnoteWorkspace.workspace.auto.startDate")}</span>
            <input type="date" className={styles.input} data-testid="automation-start-date" value={trigger.start_date ?? ""}
              max={trigger.end_date || undefined}
              onChange={(event) => onChange(event.target.value ? { ...trigger, start_date: event.target.value } : without(trigger, "start_date") as AutomationTrigger)} />
          </label>
          <label className={styles.row}>
            <span>{t("mrnoteWorkspace.workspace.auto.endDate")}</span>
            <input type="date" className={styles.input} data-testid="automation-end-date" value={trigger.end_date ?? ""}
              min={trigger.start_date || undefined}
              onChange={(event) => onChange(event.target.value ? { ...trigger, end_date: event.target.value } : without(trigger, "end_date") as AutomationTrigger)} />
          </label>
        </div>
      ) : null}
    </div>
  );
}

// ── the panel ──────────────────────────────────────────────────────────────────────────────────────────

export interface AutomationsPanelProps {
  readonly databaseId: string;
  readonly notebookId?: string | null;
  /** The view the panel was opened from: a new automation starts limited to it when it narrows the records. */
  readonly viewId?: string | null;
  readonly locale?: string;
  /** Open an agent's own window (the host's window manager); absent, agents are listed without a way to open. */
  readonly onOpenAgent?: (agent: Agent) => void;
  


  readonly properties?: readonly DatabaseProperty[] | null;
}

export default function AutomationsPanel({ databaseId, notebookId, viewId, locale, onOpenAgent, properties: read }: AutomationsPanelProps) {
  const t = useTranslations("console-notebooks");
  const dbT = useDbT();
  const [database, setDatabase] = useState<DatabaseOut | null>(null);
  const [items, setItems] = useState<Automation[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<{ id: string; runs: AutomationRun[] | null } | null>(null);
  const { people, me } = useDatabasePeople(databaseId);

  const load = useCallback(() =>
    apiGet<{ automations: Automation[]; can_edit?: boolean }>(`${BASE}?database_id=${encodeURIComponent(databaseId)}`)
      .then((answer) => { setItems(answer.automations ?? []); setCanEdit(answer.can_edit !== false); })
      .catch(() => setFailed(t("mrnoteWorkspace.workspace.trash.failed"))), [databaseId, t]);

  useEffect(() => {
    void getDatabase(databaseId).then(setDatabase, () => setFailed(t("mrnoteWorkspace.workspace.trash.failed")));
    void load();
  }, [databaseId, load, t]);

  const notebook = notebookId || database?.notebook_id || null;
  useEffect(() => {
    if (!notebook) return;
    let cancelled = false;
    void listAgents(notebook).then((answer) => {
      if (cancelled) return;
      setAgents(answer.filter((agent) => (agent.triggers ?? []).some((trigger) => trigger.database_id === databaseId)));
    }, () => undefined);
    return () => { cancelled = true; };
  }, [notebook, databaseId]);

  const properties = useMemo(() => (read && read.length > 0 ? read : database?.schema.properties) ?? [], [read, database]);
  const views = database?.views ?? [];
  const viewName = (id?: string | null) => (id ? views.find((view) => view.id === id)?.name ?? null : null);

  const automations = (items ?? []).filter((item) => item.kind === "automation");
  const buttons = (items ?? []).filter((item) => item.kind === "button");

  // the preview (DESIGN-13 3.2 A1): what it would write, written nowhere; a save that would change more than 100 rows
  // asks again (the second Save is the yes)
  // both are of the draft they were made for: an edit after them leaves them behind
  const [previewFor, setPreviewFor] = useState<{ draft: Draft; preview: AutomationPreview; many: number | null } | null>(null);
  const preview = previewFor && previewFor.draft === draft ? previewFor.preview : null;
  const confirmMany = previewFor && previewFor.draft === draft ? previewFor.many : null;
  const previewOf = (current: Draft) => apiPost<AutomationPreview>(`${BASE}/preview`, {
    database_id: databaseId, kind: "automation", name: current.name.trim(), trigger: triggerOf(current), actions: current.actions,
  });
  const showPreview = async () => {
    if (!draft) return;
    setFailed(null);
    try {
      const seen = await previewOf(draft);
      setPreviewFor({ draft, preview: seen, many: confirmMany });
    } catch (error) {
      const message = (error as { message?: string } | null)?.message;
      setFailed(message && message.length < 200 ? message : t("mrnoteWorkspace.workspace.auto.saveFailed"));
    }
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setFailed(null);
    const body = { name: draft.name.trim(), trigger: triggerOf(draft), actions: draft.actions };
    if (confirmMany === null) {
      const seen = await previewOf(draft).catch(() => null);
      const many = (seen?.actions ?? []).filter((item) => item.many).reduce((sum, item) => sum + (item.matched ?? 0), 0);
      // commands on the workbook are reviewed as they are saved (DESIGN-13 3.2 A3): the preview first, Save again is the yes
      const commands = (seen?.actions ?? []).some((item) => item.commands);
      if (seen && (many > 0 || commands)) {
        setPreviewFor({ draft, preview: seen, many });
        setSaving(false);
        return;
      }
    }
    try {
      if (draft.id) await apiPatch(`${BASE}/${draft.id}`, body);
      else await apiPost(BASE, { database_id: databaseId, kind: "automation", ...body });
      setDraft(null);
      setPreviewFor(null);
      void load();
    } catch (error) {
      const message = (error as { message?: string } | null)?.message;
      setFailed(message && message.length < 200 ? message : t("mrnoteWorkspace.workspace.auto.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (automation: Automation, enabled: boolean) =>
    void apiPatch(`${BASE}/${automation.id}`, { enabled }).then(load, () => setFailed(t("mrnoteWorkspace.workspace.auto.saveFailed")));

  const showHistory = (automation: Automation) => {
    if (history?.id === automation.id) { setHistory(null); return; }
    setHistory({ id: automation.id, runs: null });
    void apiGet<{ runs: AutomationRun[] }>(`${BASE}/${automation.id}/runs`).then(
      (answer) => setHistory((open) => (open?.id === automation.id ? { id: automation.id, runs: answer.runs ?? [] } : open)),
      () => setHistory(null),
    );
  };

  // "Undo this run" (DESIGN-13 3.2 A1): the rows it made deleted, the values it changed put back -- a value someone
  // changed since kept, and said so; the history read again so the run shows as undone
  const [undoing, setUndoing] = useState<string | null>(null);
  const undoRun = async (automation: Automation, run: AutomationRun) => {
    setUndoing(run.id);
    setFailed(null);
    try {
      await apiPost(`${BASE}/runs/${run.id}/undo`, {});
      const answer = await apiGet<{ runs: AutomationRun[] }>(`${BASE}/${automation.id}/runs`);
      setHistory((open) => (open?.id === automation.id ? { id: automation.id, runs: answer.runs ?? [] } : open));
    } catch {
      setFailed(t("mrnoteWorkspace.workspace.auto.run.undoFailed"));
    } finally {
      setUndoing(null);
    }
  };

  const row = (automation: Automation) => (
    <li key={automation.id} className={styles.item} data-testid="workspace-automation" data-paused={automation.paused || undefined}>
      {automation.kind === "automation" ? (
        <label className={styles.toggle} title={t("mrnoteWorkspace.workspace.auto.active")}>
          <Switch checked={automation.enabled} disabled={!canEdit} aria-label={t("mrnoteWorkspace.workspace.auto.active")}
            data-testid="workspace-automation-active" onChange={(event) => toggle(automation, event.target.checked)} />
        </label>
      ) : null}
      <span className={styles.text}>
        <strong>{automation.name || describe(automation, t, viewName(automation.scope_view_id))}</strong>
        {automation.name ? <span className={styles.muted}>{describe(automation, t, viewName(automation.scope_view_id))}</span> : null}
        <span className={styles.muted}>
          {automation.last_run_at ? t("mrnoteWorkspace.workspace.auto.lastRun", { time: when(automation.last_run_at, locale) }) : t("mrnoteWorkspace.workspace.auto.neverRun")}
        </span>
        {automation.paused ? (
          <span className={styles.error} role="status" data-testid="workspace-automation-paused">
            {t("mrnoteWorkspace.workspace.auto.paused")}{automation.last_error ? `: ${automation.last_error}` : ""}
            {canEdit ? (
              <button type="button" className={styles.textButton} data-testid="workspace-automation-resume" onClick={() => toggle(automation, true)}>
                {t("mrnoteWorkspace.workspace.auto.turnOnAgain")}
              </button>
            ) : null}
          </span>
        ) : automation.last_error ? <span className={styles.error}>{automation.last_error}</span> : null}
        {automation.attention?.option_gone?.length ? (
          <span className={styles.error} role="status" data-testid="workspace-automation-attention">
            {t("mrnoteWorkspace.workspace.auto.attention.optionGone")}
          </span>
        ) : null}
        {history?.id === automation.id ? (
          <ul className={styles.runs} data-testid="workspace-automation-runs">
            {history.runs === null ? <li className={styles.muted} aria-busy="true">…</li> : null}
            {history.runs?.length === 0 ? <li className={styles.muted}>{t("mrnoteWorkspace.workspace.auto.neverRun")}</li> : null}
            {(history.runs ?? []).map((run) => (
              <li key={run.id} className={run.status === "failed" || run.detail?.warnings?.length ? styles.error : styles.muted}
                data-testid={run.detail?.warnings?.length ? "workspace-automation-run-warning" : undefined}>
                {when(run.started_at, locale)} · {t(run.status === "failed" ? "mrnoteWorkspace.workspace.auto.run.failed"
                  : run.detail?.warnings?.length ? "mrnoteWorkspace.workspace.auto.run.warned" : "mrnoteWorkspace.workspace.auto.run.succeeded")}
                {run.detail?.error_code === "connector_missing" ? (
                  <span data-testid="workspace-automation-run-connect"> · {t("mrnoteWorkspace.workspace.auto.run.connectMissing", { app: connectorApp(run.detail.error_details?.provider) })}</span>
                ) : run.detail?.error ? ` · ${run.detail.error}` : ""}
                {(run.detail?.warnings ?? []).map((warning, at) => (
                  <span key={at}> · {t("mrnoteWorkspace.workspace.auto.warning.optionGone", { column: warning.column, option: warning.option })}</span>
                ))}
                {run.detail?.rolled_back && !run.detail.rolled_back.error ? (
                  <span className={styles.runNote} data-testid="workspace-automation-run-rolled-back"> · {t("mrnoteWorkspace.workspace.auto.run.rolledBack")}</span>
                ) : null}
                {run.detail?.undone ? (
                  <span className={styles.runNote} data-testid="workspace-automation-run-undone"> · {t("mrnoteWorkspace.workspace.auto.run.undone")}
                    {run.detail.kept?.length ? ` · ${t("mrnoteWorkspace.workspace.auto.run.kept", { count: run.detail.kept.length })}` : ""}
                  </span>
                ) : null}
                {run.undoable && canEdit ? (
                  <button type="button" className={styles.textButton} data-testid="workspace-automation-run-undo"
                    disabled={undoing === run.id} aria-busy={undoing === run.id || undefined}
                    onClick={() => void undoRun(automation, run)}>
                    {t("mrnoteWorkspace.workspace.auto.run.undo")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </span>
      <span className={styles.rowTools}>
        <button type="button" className={styles.textButton} onClick={() => showHistory(automation)}>{t("mrnoteWorkspace.workspace.auto.history")}</button>
        {canEdit && automation.kind === "automation" ? (
          <button type="button" className={styles.textButton} data-testid="workspace-automation-edit" onClick={() => setDraft(draftOf(automation))}>{t("mrnoteWorkspace.workspace.auto.editButton")}</button>
        ) : null}
        {canEdit ? (
          <button type="button" className={styles.textButton} onClick={() => void apiDelete(`${BASE}/${automation.id}`).then(load)}>{t("mrnoteWorkspace.workspace.auto.delete")}</button>
        ) : null}
      </span>
    </li>
  );

  const editor = draft ? (
    <div className={styles.form} data-testid="workspace-automation-form">
      <input className={styles.input} placeholder={t("mrnoteWorkspace.workspace.auto.name")} aria-label={t("mrnoteWorkspace.workspace.auto.name")} value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      <section className={styles.section}>
        <div className={styles.row}>
          <span>{t("mrnoteWorkspace.workspace.auto.when")}</span>
          {draft.triggers.length > 1 ? (
            <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.when")} value={draft.mode} data-testid="automation-mode"
              onChange={(event) => setDraft({ ...draft, mode: event.target.value === "all" ? "all" : "any" })}>
              <option value="any">{t("mrnoteWorkspace.workspace.auto.any")}</option>
              <option value="all">{t("mrnoteWorkspace.workspace.auto.all")}</option>
            </Select>
          ) : null}
        </div>
        {draft.triggers.map((trigger, index) => (
          <div key={index} className={styles.card}>
            <TriggerEditor trigger={trigger} properties={properties} people={people} t={t} locale={locale} alone={draft.triggers.length === 1}
              onChange={(next) => setDraft(withTriggers(draft, draft.triggers.map((item, at) => (at === index ? next : item)), databaseId))} />
            {draft.triggers.length > 1 ? (
              <button type="button" className={styles.iconText} aria-label={t("mrnoteWorkspace.workspace.auto.remove")}
                onClick={() => setDraft({ ...draft, triggers: draft.triggers.filter((_item, at) => at !== index) })}>×</button>
            ) : null}
          </div>
        ))}
        {draft.triggers.length < 5 && !draft.triggers.some((trigger) => trigger.type === "schedule") ? (
          <button type="button" className={styles.textButton} data-testid="automation-add-trigger"
            onClick={() => setDraft({ ...draft, triggers: [...draft.triggers, { type: "property_edited", property_id: properties[0]?.id ?? "title" }] })}>
            + {t("mrnoteWorkspace.workspace.auto.addTrigger")}
          </button>
        ) : null}
        {!draft.triggers.some((trigger) => trigger.type === "schedule") && views.length > 0 ? (
          <label className={styles.row}>
            <span>{t("mrnoteWorkspace.workspace.auto.applyTo")}</span>
            <Select className={styles.input} value={draft.scope} data-testid="automation-scope" onChange={(event) => setDraft({ ...draft, scope: event.target.value })}>
              <option value="">{t("mrnoteWorkspace.workspace.auto.everyRecord")}</option>
              {views.map((view) => <option key={view.id} value={view.id}>{view.name || t("mrnoteWorkspace.workspace.auto.untitled")}</option>)}
            </Select>
          </label>
        ) : null}
        {!draft.triggers.some((trigger) => trigger.type === "schedule") ? (
          <div className={`${styles.stack} ${styles.conditions} ${dbStyles.dbTokens}`} data-testid="automation-conditions">
            <span>{t("mrnoteWorkspace.workspace.auto.conditions")}</span>
            <PeopleContext.Provider value={{ people: [...people], me: me ?? null }}>
              <ConditionList conditions={draft.conditions} schema={{ ...(database?.schema ?? { version: 1 }), properties: [...properties] }} t={dbT}
                onChange={(conditions) => setDraft({ ...draft, conditions })} />
            </PeopleContext.Provider>
          </div>
        ) : null}
      </section>
      <section className={styles.section}>
        <div className={styles.row}><span>{t("mrnoteWorkspace.workspace.auto.then")}</span></div>
        <ActionListEditor value={draft.actions} databaseId={databaseId} notebookId={notebook} properties={properties} people={people}
          attention={attentionOf(automations.find((item) => item.id === draft.id) ?? null, t)}
          kinds={draft.triggers.some((trigger) => trigger.type === "schedule") ? ACTIONS.filter((kind) => !ROW_ACTIONS.includes(kind)) : ACTIONS}
          onChange={(actions) => setDraft({ ...draft, actions })} />
      </section>
      {preview ? (
        <ul className={`${styles.runs} ${styles.runNote}`} data-testid="automation-preview">
          {preview.actions.map((item) => (
            <li key={item.index} className={item.gone || item.many || item.commands?.refused?.length || item.commands?.error ? styles.error : styles.muted}>
              {t(`mrnoteWorkspace.workspace.auto.action.${item.type}` as never)}
              {item.database ? ` · ${item.database}` : ""}
              {item.columns?.length ? `: ${item.columns.join(", ")}` : ""}
              {item.gone ? ` · ${t("mrnoteWorkspace.workspace.auto.preview.gone")}` : ""}
              {item.commands ? ` · ${item.commands.refused?.length || item.commands.error
                ? t("mrnoteWorkspace.workspace.auto.preview.commandsRefused", { detail: item.commands.message
                  ?? item.commands.refused!.map((one) => `${one.command} ${one.detail ?? one.code}`).join("; ") })
                : t("mrnoteWorkspace.workspace.auto.preview.commands", { cells: item.commands.cells ?? 0 })}${item.commands.fields?.length ? ` · ${item.commands.fields.join(", ")}` : ""}` : ""}
              {item.type === "edit_records" && !item.gone ? ` · ${item.matched === null || item.matched === undefined
                ? t("mrnoteWorkspace.workspace.auto.preview.matchedLater") : t("mrnoteWorkspace.workspace.auto.preview.matched", { count: item.matched })}` : ""}
            </li>
          ))}
          {preview.next_run_at ? <li className={styles.muted}>{t("mrnoteWorkspace.workspace.auto.preview.next", { time: when(preview.next_run_at, locale) })}</li> : null}
        </ul>
      ) : null}
      {confirmMany !== null ? (
        <p className={`${styles.error} ${styles.runNote}`} role="alert" data-testid="automation-confirm-many">
          {confirmMany > 0 ? t("mrnoteWorkspace.workspace.auto.confirmMany", { count: confirmMany }) : t("mrnoteWorkspace.workspace.auto.confirmCommands")}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <button type="button" className={styles.textButton} onClick={() => { setDraft(null); setPreviewFor(null); }}>{t("mrnoteWorkspace.workspace.auto.cancel")}</button>
        <button type="button" className={styles.textButton} onClick={() => void showPreview()} data-testid="automation-preview-run">
          {t("mrnoteWorkspace.workspace.auto.previewButton")}
        </button>
        <button type="button" className={styles.primary} disabled={saving} onClick={() => void save()} data-testid="workspace-automation-save">
          {t("mrnoteWorkspace.workspace.auto.save")}
        </button>
      </div>
    </div>
  ) : null;

  const scopeView = viewId && views.find((view) => view.id === viewId && (view.config as { filter?: unknown } | undefined)?.filter) ? viewId : "";
  return (
    <div className={styles.panel} data-testid="workspace-automations-panel">
      {items === null && !failed ? <div className={styles.loading} aria-busy="true" /> : null}
      {failed ? <p className={styles.error} role="alert">{failed}</p> : null}
      {editor ?? (
        <>
          {items && automations.length === 0 ? <p className={styles.note}>{t("mrnoteWorkspace.workspace.auto.empty")}</p> : null}
          <ul className={styles.list}>{automations.map(row)}</ul>
          {canEdit ? (
            <button type="button" className={styles.primary} data-testid="workspace-automation-new"
              onClick={() => setDraft({ ...draftOf(null), scope: scopeView, actions: [{ type: "set_property", values: {} }] })}>
              {t("mrnoteWorkspace.workspace.auto.new")}
            </button>
          ) : null}
          {buttons.length > 0 ? (
            <>
              <h3 className={styles.heading}>{t("mrnoteWorkspace.workspace.auto.buttons")}</h3>
              <ul className={styles.list}>{buttons.map(row)}</ul>
            </>
          ) : null}
          {agents.length > 0 ? (
            <>
              <h3 className={styles.heading}>{t("mrnoteWorkspace.workspace.auto.agents")}</h3>
              <p className={styles.note}>{t("mrnoteWorkspace.workspace.auto.agentsHint")}</p>
              <ul className={styles.list} data-testid="workspace-automation-agents">
                {agents.map((agent) => (
                  <li key={agent.id} className={styles.item}>
                    <span className={styles.text}>
                      <strong>{agent.name}</strong>
                      <span className={styles.muted}>{agent.enabled ? t("mrnoteWorkspace.workspace.auto.active") : t("mrnoteWorkspace.workspace.auto.off")}</span>
                    </span>
                    {onOpenAgent ? (
                      <button type="button" className={styles.textButton} onClick={() => onOpenAgent(agent)}>{t("mrnoteWorkspace.workspace.auto.openButton")}</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
