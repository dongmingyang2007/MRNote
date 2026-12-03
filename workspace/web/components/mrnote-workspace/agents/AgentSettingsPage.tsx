"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { ChatModelPicker } from "@/components/console/editor/ChatModelPicker";
import { Check, ChevronDown, Lock, Play, Plus, Trash2, X, Eye } from "@/components/office-ribbon/icons/houseIcons";
import { getDatabase } from "@/lib/databases/api";
import type { DatabaseProperty } from "@/lib/databases/types";
import { AUTO_CHAT_MODEL } from "@/lib/chat-model-preference";
import {
  DATABASE_TRIGGER_TYPES, DEFAULT_AGENT_OPTIONS, PAGE_UPDATE_QUIET_SECONDS, grantName, grantOpenTarget, grantOptions, listAgents, monthName, notebookFolders, triggerSummary,
  type Agent, type AgentFolder, type AgentGrant, type AgentOptions, type AgentTrigger, type AgentTriggerType, type GrantOption,
} from "@/lib/mrnote-workspace/agents";
import { useMenuPresence } from "@/lib/use-menu-presence";

import { useChatModels } from "./AgentSetupChat";
import { ConceptArtwork } from "@/components/notebook/art/ConceptArtwork";
import { AGENT_ICON_KINDS, AgentIcon, agentIconKind, agentIconValue } from "./AgentIcon";
import { AgentConnections } from "./AgentConnections";
import { AgentMemoryDialog } from "./AgentMemory";
import { AgentWebhook } from "./AgentWebhook";
import { InstructionsEditor } from "./InstructionsEditor";
import { useOpenAgentPage } from "./useOpenAgentPage";
import type { AgentForm, T } from "./agentForm";
import styles from "./AgentSettings.module.css";
import { Checkbox, NumberField, Select, TimeField } from "@/components/ui/FieldControls";

type Menu = { x: number; y: number; entries: PointerContextMenuEntry[]; label: string; testId: string } | null;

function anchor(event: { currentTarget: HTMLElement }, width = 0): { x: number; y: number } {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: width ? Math.max(8, rect.right - width) : rect.left, y: rect.bottom + 4 };
}

/** The settings' own switch (`cupset-switch`, globals.css), at the row's end. */
export function Switch({ checked, onChange, label, disabled, testId }: { checked: boolean; onChange(next: boolean): void; label: string; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} data-testid={testId} disabled={disabled}
      className={styles.check} onClick={() => onChange(!checked)}>
      {checked ? <Check size={11} strokeWidth={3} aria-hidden /> : null}
    </button>
  );
}

function Card({ id, title, lead, changed, children, testId }: { id: string; title: string; lead: string; changed?: boolean; children: ReactNode; testId: string }) {
  return (
    <section className={styles.block} data-section={id} data-testid={testId}>
      <header className={styles.blockHead}>
        <h3 className={styles.blockTitle}>{title}</h3>
        <p className={styles.blockLead}>{lead}</p>
      </header>
      <div className={styles.card} data-changed={changed || undefined}>{children}</div>
    </section>
  );
}

function Row({ icon, title, hint, end, children, testId, tone }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; end?: ReactNode; children?: ReactNode; testId?: string; tone?: "muted" }) {
  return (
    <div className={styles.row} data-testid={testId} data-tone={tone}>
      <div className={styles.rowMain}>
        {icon ? <span className={styles.rowIcon} aria-hidden>{icon}</span> : null}
        <div className={styles.rowText}>
          <div className={styles.rowTitle}>{title}</div>
          {hint ? <div className={styles.rowHint}>{hint}</div> : null}
        </div>
        {end ? <div className={styles.rowEnd}>{end}</div> : null}
      </div>
      {children}
    </div>
  );
}

function AddButton({ label, onClick, testId, disabled }: { label: string; onClick(event: React.MouseEvent<HTMLButtonElement>): void; testId?: string; disabled?: boolean }) {
  return (
    <button type="button" className={styles.add} onClick={onClick} data-testid={testId} disabled={disabled}>
      <Plus size={14} aria-hidden /><span>{label}</span>
    </button>
  );
}

const TRIGGER_ICON: Record<string, ReactNode> = {
  schedule: <ConceptArtwork kind="schedule" />, record_added: <ConceptArtwork kind="database" />, record_updated: <ConceptArtwork kind="database" />,
  record_removed: <ConceptArtwork kind="database" />, comment: <ConceptArtwork kind="comment" />, mention: <ConceptArtwork kind="mention" />,
  meeting_notes_finished: <ConceptArtwork kind="meeting" />, webhook: <ConceptArtwork kind="webhook" />,
  page_updated: <ConceptArtwork kind="page" />, page_in_folder: <ConceptArtwork kind="page" />, calendar_event_starting: <ConceptArtwork kind="schedule" />,
  connector_event: <ConceptArtwork kind="event" />, calendar_event_changed: <ConceptArtwork kind="schedule" />,
};

/** The agent's notebook's folders (what a folder trigger watches); [] until read or without a notebook. */
function useFolders(notebookId: string | undefined, wanted: boolean): AgentFolder[] {
  const [held, setHeld] = useState<{ id: string; folders: AgentFolder[] } | null>(null);
  useEffect(() => {
    if (!notebookId || !wanted) return;
    let live = true;
    void notebookFolders(notebookId).then((folders) => { if (live) setHeld({ id: notebookId, folders }); }).catch(() => undefined);
    return () => { live = false; };
  }, [notebookId, wanted]);
  return held && held.id === notebookId ? held.folders : [];
}

/** B5: a custom repeat's limits (the server's own) and the days a yearly date may name (29 February has no every year). */
const CUSTOM_LIMITS: Record<NonNullable<AgentTrigger["unit"]>, number> = { day: 365, week: 52, month: 12 };
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const quietLabel = (t: T, seconds: number) => (seconds < 60 ? t("mrnoteWorkspace.agents.afterSeconds", { count: seconds }) : t("mrnoteWorkspace.agents.afterMinutes", { count: Math.round(seconds / 60) }));

const NO_VIEWS: { id: string; name: string }[] = [];
const NO_PROPERTIES: DatabaseProperty[] = [];

/** A database's properties and views (B16: a trigger may watch one view's rows). */
function useDatabaseShape(databaseId: string | undefined): { properties: DatabaseProperty[]; views: { id: string; name: string }[] } {
  const [held, setHeld] = useState<{ id: string; properties: DatabaseProperty[]; views: { id: string; name: string }[] } | null>(null);
  useEffect(() => {
    if (!databaseId) return;
    let live = true;
    void getDatabase(databaseId).then((found) => {
      if (live) setHeld({ id: databaseId, properties: found.schema.properties, views: (found.views ?? []).map((view) => ({ id: view.id, name: view.name })) });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [databaseId]);
  return held && held.id === databaseId ? held : { properties: NO_PROPERTIES, views: NO_VIEWS };
}

function TriggerItem({ t, trigger, databases, pages, folders, disabled, startOpen, onChange, onRemove, agentId }: {
  t: T; trigger: AgentTrigger; databases: AgentGrant[]; pages: AgentGrant[]; folders: AgentFolder[]; disabled: boolean; startOpen: boolean; onChange(next: AgentTrigger): void; onRemove(): void;
  agentId: string | null;
}) {
  const [open, setOpen] = useState(startOpen);
  const presence = useMenuPresence(open);
  const { properties, views } = useDatabaseShape(DATABASE_TRIGGER_TYPES.includes(trigger.type) ? trigger.database_id : undefined);
  const names = useMemo(() => new Map(databases.map((grant) => [grant.id, grantName(t, grant)])), [databases]);
  const pageNames = useMemo(() => new Map(pages.map((grant) => [grant.id, grantName(t, grant)])), [pages]);
  const folderNames = useMemo(() => new Map(folders.map((folder) => [folder.id, folder.name])), [folders]);
  const editable = trigger.type !== "mention" && trigger.type !== "meeting_notes_finished";
  // a webhook trigger opens to its address at once
  return (
    <div className={styles.trigger} data-testid="agent-trigger" data-type={trigger.type}>
      <div className={styles.rowMain}>
        <span className={styles.rowIcon} aria-hidden>{TRIGGER_ICON[trigger.type]}</span>
        <button type="button" className={styles.triggerHead} aria-expanded={editable ? open : undefined} disabled={!editable} onClick={() => setOpen((held) => !held)}>
          <span className={styles.rowTitle}>{triggerSummary(trigger, t, names, pageNames, folderNames)}</span>
          {editable ? <ChevronDown size={13} className={styles.chevron} data-open={open || undefined} aria-hidden /> : null}
        </button>
        {!disabled && (
          <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} title={t("mrnoteWorkspace.agents.remove")} onClick={onRemove} data-testid="agent-trigger-remove">
            <Trash2 size={14} aria-hidden />
          </button>
        )}
      </div>
      {presence.mounted && editable ? (
        <div className={styles.triggerBody} data-state={presence.state}>
          {trigger.type === "schedule" && (
            <div className={styles.fields}>
              <Select value={trigger.every ?? "day"} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.everyLabel")} onChange={(event) => {
                const every = event.target.value as AgentTrigger["every"];
                onChange({ ...trigger, every, ...(every === "custom" ? { interval: trigger.interval ?? 1, unit: trigger.unit ?? "day" } : {}), ...(every === "year" ? { month: trigger.month ?? 1, day: Math.min(28, trigger.day ?? 1) } : {}) });
              }}>
                {(["day", "weekday", "week", "month", "year", "custom"] as const).map((every) => <option key={every} value={every}>{t(`mrnoteWorkspace.agents.every.${every}`)}</option>)}
              </Select>
              {trigger.every === "custom" && (
                // B5: every N days / weeks / months, from the day it is set
                <>
                  <NumberField min={1} max={CUSTOM_LIMITS[trigger.unit ?? "day"]} value={trigger.interval ?? 1} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.intervalLabel")} className={styles.narrow}
                    data-testid="agent-schedule-interval"
                    onChange={(event) => onChange({ ...trigger, interval: Math.min(CUSTOM_LIMITS[trigger.unit ?? "day"], Math.max(1, Math.round(Number(event.target.value)) || 1)) })} />
                  <Select value={trigger.unit ?? "day"} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.unitLabel")} data-testid="agent-schedule-unit"
                    onChange={(event) => {
                      const unit = event.target.value as NonNullable<AgentTrigger["unit"]>;
                      onChange({ ...trigger, unit, interval: Math.min(CUSTOM_LIMITS[unit], trigger.interval ?? 1) });
                    }}>
                    {(["day", "week", "month"] as const).map((unit) => <option key={unit} value={unit}>{t(`mrnoteWorkspace.agents.unit.${unit}`)}</option>)}
                  </Select>
                </>
              )}
              {trigger.every === "year" && (
                <>
                  <Select value={trigger.month ?? 1} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.monthLabel")} data-testid="agent-schedule-month"
                    onChange={(event) => { const month = Number(event.target.value); onChange({ ...trigger, month, day: Math.min(DAYS_IN_MONTH[month - 1], trigger.day ?? 1) }); }}>
                    {DAYS_IN_MONTH.map((_, at) => <option key={at + 1} value={at + 1}>{monthName(at + 1)}</option>)}
                  </Select>
                  <NumberField min={1} max={DAYS_IN_MONTH[(trigger.month ?? 1) - 1]} value={trigger.day ?? 1} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.dayOfMonth")} className={styles.narrow}
                    onChange={(event) => onChange({ ...trigger, day: Math.min(DAYS_IN_MONTH[(trigger.month ?? 1) - 1], Math.max(1, Number(event.target.value) || 1)) })} />
                </>
              )}
              {(trigger.every === "week" || (trigger.every === "custom" && trigger.unit === "week")) && (
                <Select value={trigger.weekday ?? 0} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.weekdayLabel")} onChange={(event) => onChange({ ...trigger, weekday: Number(event.target.value) })}>
                  {[0, 1, 2, 3, 4, 5, 6].map((day) => <option key={day} value={day}>{t(`mrnoteWorkspace.agents.weekday.${day}`)}</option>)}
                </Select>
              )}
              {(trigger.every === "month" || (trigger.every === "custom" && trigger.unit === "month")) && (
                <NumberField min={1} max={28} value={trigger.day ?? 1} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.dayOfMonth")} className={styles.narrow}
                  onChange={(event) => onChange({ ...trigger, day: Math.min(28, Math.max(1, Number(event.target.value) || 1)) })} />
              )}
              <TimeField className={styles.time} value={trigger.at ?? "09:00"} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.at")} onChange={(event) => onChange({ ...trigger, at: event.target.value })} />
              <span className={styles.muted}>{trigger.tz}</span>
            </div>
          )}
          {DATABASE_TRIGGER_TYPES.includes(trigger.type) && (
            <div className={styles.fields}>
              <Select value={trigger.database_id ?? ""} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.database")} onChange={(event) => onChange({ type: trigger.type, database_id: event.target.value })}>
                <option value="">{t("mrnoteWorkspace.agents.chooseDatabase")}</option>
                {databases.map((grant) => <option key={grant.id} value={grant.id}>{grantName(t, grant)}</option>)}
              </Select>
              {trigger.type === "record_updated" && (
                <>
                  <Select value={trigger.property_id ?? ""} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.property")}
                    onChange={(event) => onChange({ ...trigger, property_id: event.target.value || undefined, to: event.target.value ? trigger.to : undefined })}>
                    <option value="">{t("mrnoteWorkspace.agents.anyProperty")}</option>
                    {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
                  </Select>
                  {trigger.property_id && (
                    <input type="text" value={trigger.to ?? ""} disabled={disabled} placeholder={t("mrnoteWorkspace.agents.toAnyValue")} aria-label={t("mrnoteWorkspace.agents.toValue")}
                      onChange={(event) => onChange({ ...trigger, to: event.target.value || undefined })} />
                  )}
                </>
              )}
              {trigger.database_id && (
                <>
                  <Select value={trigger.view_id ?? ""} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.viewLabel")} data-testid="agent-trigger-view"
                    onChange={(event) => onChange({ ...trigger, view_id: event.target.value || undefined })}>
                    <option value="">{t("mrnoteWorkspace.agents.anyView")}</option>
                    {views.map((view) => <option key={view.id} value={view.id}>{view.name || view.id}</option>)}
                  </Select>
                  <KeywordInput t={t} value={trigger.keyword} disabled={disabled} onChange={(keyword) => onChange({ ...trigger, keyword })} />
                </>
              )}
            </div>
          )}
          {trigger.type === "webhook" && <AgentWebhook t={t} agentId={agentId} disabled={disabled} />}
          {trigger.type === "page_updated" && (
            <div className={styles.fields} data-testid="agent-trigger-page-updated">
              <Select value={trigger.database_id ? `database:${trigger.database_id}` : trigger.page_id ? `page:${trigger.page_id}` : ""} disabled={disabled}
                aria-label={t("mrnoteWorkspace.agents.pageOrDatabase")}
                onChange={(event) => {
                  const [kind, id] = event.target.value.split(/:(.*)/s);
                  onChange({ type: "page_updated", debounce_seconds: trigger.debounce_seconds, ...(kind === "database" ? { database_id: id } : kind === "page" ? { page_id: id } : {}) });
                }}>
                <option value="">{t("mrnoteWorkspace.agents.chooseWatched")}</option>
                {pages.map((grant) => <option key={`p${grant.id}`} value={`page:${grant.id}`}>{grantName(t, grant)}</option>)}
                {databases.map((grant) => <option key={`d${grant.id}`} value={`database:${grant.id}`}>{grantName(t, grant)}</option>)}
              </Select>
              <Select value={trigger.debounce_seconds ?? 120} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.quietFor")}
                onChange={(event) => onChange({ ...trigger, debounce_seconds: Number(event.target.value) })}>
                {PAGE_UPDATE_QUIET_SECONDS.map((seconds) => <option key={seconds} value={seconds}>{quietLabel(t, seconds)}</option>)}
              </Select>
            </div>
          )}
          {trigger.type === "page_in_folder" && (
            <div className={styles.fields} data-testid="agent-trigger-page-in-folder">
              {/* */}
              <Select value={trigger.folder_id ?? (trigger.folder_name !== undefined ? NEW_FOLDER : "")} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.folder")}
                onChange={(event) => onChange(event.target.value === NEW_FOLDER ? { type: "page_in_folder", folder_name: trigger.folder_name ?? "" }
                  : { type: "page_in_folder", folder_id: event.target.value || undefined })}>
                <option value="">{folders.length ? t("mrnoteWorkspace.agents.chooseFolder") : t("mrnoteWorkspace.agents.noFolders")}</option>
                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                <option value={NEW_FOLDER}>{t("mrnoteWorkspace.agents.newFolderOption", { name: trigger.folder_name || "…" })}</option>
              </Select>
              {!trigger.folder_id && trigger.folder_name !== undefined ? (
                <input type="text" value={trigger.folder_name} disabled={disabled} maxLength={200} placeholder={t("mrnoteWorkspace.agents.newFolderPlaceholder")}
                  aria-label={t("mrnoteWorkspace.agents.newFolderPlaceholder")} data-testid="agent-trigger-new-folder"
                  onChange={(event) => onChange({ type: "page_in_folder", folder_name: event.target.value })} />
              ) : null}
            </div>
          )}
          {trigger.type === "calendar_event_starting" && (
            <div className={styles.fields} data-testid="agent-trigger-calendar">
              <NumberField min={1} max={1440} value={trigger.minutes_before ?? 15} disabled={disabled} className={styles.narrow}
                aria-label={t("mrnoteWorkspace.agents.minutesBefore")}
                onChange={(event) => onChange({ ...trigger, minutes_before: Math.min(1440, Math.max(1, Math.round(Number(event.target.value) || 15))) })} />
              <input type="text" value={trigger.match ?? ""} disabled={disabled} maxLength={200} placeholder={t("mrnoteWorkspace.agents.titleContains")}
                aria-label={t("mrnoteWorkspace.agents.titleContains")} onChange={(event) => onChange({ ...trigger, match: event.target.value || undefined })} />
              {/* */}
              <label className={styles.muted}>
                <Checkbox checked={Boolean(trigger.meetings_only)} disabled={disabled} data-testid="agent-calendar-meetings-only"
                  onChange={(event) => onChange({ ...trigger, meetings_only: event.target.checked || undefined })} />
                {" "}{t("mrnoteWorkspace.agents.meetingsOnly")}
              </label>
              <span className={styles.muted}>{t("mrnoteWorkspace.agents.calendarWhose")}</span>
            </div>
          )}
          {trigger.type === "calendar_event_changed" && (
            // B12: an event created, updated or cancelled, by title, place or organizer words
            <div className={styles.fields} data-testid="agent-trigger-calendar-changed">
              {CALENDAR_CHANGES.map((change) => {
                const held = trigger.changes ?? CALENDAR_CHANGES;
                return (
                  <label key={change} className={styles.muted}>
                    <Checkbox checked={held.includes(change)} disabled={disabled || (held.length === 1 && held.includes(change))} data-testid={`agent-calendar-${change}`}
                      onChange={(event) => onChange({ ...trigger, changes: CALENDAR_CHANGES.filter((item) => (item === change ? event.target.checked : held.includes(item))) })} />
                    {" "}{t(`mrnoteWorkspace.agents.calendarChange.${change}`)}
                  </label>
                );
              })}
              <input type="text" value={trigger.match ?? ""} disabled={disabled} maxLength={200} placeholder={t("mrnoteWorkspace.agents.titleContains")}
                aria-label={t("mrnoteWorkspace.agents.titleContains")} onChange={(event) => onChange({ ...trigger, match: event.target.value || undefined })} />
              <input type="text" value={trigger.location ?? ""} disabled={disabled} maxLength={200} placeholder={t("mrnoteWorkspace.agents.locationContains")}
                aria-label={t("mrnoteWorkspace.agents.locationContains")} onChange={(event) => onChange({ ...trigger, location: event.target.value || undefined })} />
              <input type="text" value={trigger.organizer ?? ""} disabled={disabled} maxLength={200} placeholder={t("mrnoteWorkspace.agents.organizerContains")}
                aria-label={t("mrnoteWorkspace.agents.organizerContains")} onChange={(event) => onChange({ ...trigger, organizer: event.target.value || undefined })} />
              <span className={styles.muted}>{t("mrnoteWorkspace.agents.calendarWhose")}</span>
            </div>
          )}
          {trigger.type === "connector_event" && (
            <div className={styles.fields} data-testid="agent-trigger-connector">
              <Select value={trigger.provider ?? "slack"} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.connector.app")}
                onChange={(event) => { const provider = event.target.value as ConnectorProvider; onChange({ type: "connector_event", provider, event: CONNECTOR_EVENTS[provider][0] }); }}>
                {(Object.keys(CONNECTOR_EVENTS) as ConnectorProvider[]).map((provider) => <option key={provider} value={provider}>{t(`mrnoteWorkspace.agents.connector.provider.${provider}`)}</option>)}
              </Select>
              <Select value={trigger.event ?? ""} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.connector.event")} data-testid="agent-trigger-connector-event"
                onChange={(event) => onChange({ ...trigger, event: event.target.value || undefined, emoji: undefined, replies: undefined })}>
                {CONNECTOR_EVENTS[(trigger.provider ?? "slack") as ConnectorProvider].map((name) => <option key={name} value={name}>{t(`mrnoteWorkspace.agents.connector.on.${trigger.provider ?? "slack"}.${name}`)}</option>)}
              </Select>
              <input type="text" value={trigger.match ?? ""} disabled={disabled} maxLength={200} aria-label={t(`mrnoteWorkspace.agents.connector.match.${trigger.provider ?? "slack"}`)}
                placeholder={t(`mrnoteWorkspace.agents.connector.match.${trigger.provider ?? "slack"}`)} onChange={(event) => onChange({ ...trigger, match: event.target.value || undefined })} />
              {trigger.provider === "slack" && trigger.event === "reaction_added" && (
                <input type="text" value={trigger.emoji ?? ""} disabled={disabled} maxLength={64} placeholder={t("mrnoteWorkspace.agents.connector.emoji")} aria-label={t("mrnoteWorkspace.agents.connector.emoji")}
                  className={styles.narrow} data-testid="agent-trigger-emoji" onChange={(event) => onChange({ ...trigger, emoji: event.target.value.replace(/:/g, "") || undefined })} />
              )}
              {trigger.provider === "slack" && trigger.event === "message" && (
                <label className={styles.muted}>
                  <Checkbox checked={Boolean(trigger.replies)} disabled={disabled} data-testid="agent-trigger-replies" onChange={(event) => onChange({ ...trigger, replies: event.target.checked || undefined })} />
                  {" "}{t("mrnoteWorkspace.agents.connector.replies")}
                </label>
              )}
            </div>
          )}
          {trigger.type === "comment" && (
            <div className={styles.fields}>
              <Select value={trigger.page_id ?? ""} disabled={disabled} aria-label={t("mrnoteWorkspace.agents.page")} onChange={(event) => onChange({ type: "comment", page_id: event.target.value || undefined, keyword: trigger.keyword })}>
                <option value="">{t("mrnoteWorkspace.agents.anyGrantedPage")}</option>
                {pages.map((grant) => <option key={grant.id} value={grant.id}>{grantName(t, grant)}</option>)}
              </Select>
              <KeywordInput t={t} value={trigger.keyword} disabled={disabled} onChange={(keyword) => onChange({ ...trigger, keyword })} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The folder select's "make a new folder" choice (its name is typed beside it). */
const NEW_FOLDER = "__new_folder__";

/** A grant's picture: a page, a database, or (B17) a notebook's shared pages (its people). */
const grantArt = (type: AgentGrant["type"]) => (type === "database" ? "database" : type === "notebook" ? "people" : "page");

const CALENDAR_CHANGES: NonNullable<AgentTrigger["changes"]> = ["created", "updated", "cancelled"];

/** B14: what each connected app's events a trigger may wait for (the server's own names). */
type ConnectorProvider = "slack" | "github" | "linear";
const CONNECTOR_EVENTS: Record<ConnectorProvider, string[]> = {
  slack: ["message", "reaction_added", "app_mention"],
  github: ["issues", "pull_request", "issue_comment", "push"],
  linear: ["Issue", "Comment"],
};

/** B16: a trigger's keyword (its row's values, or the comment's words, say it; any case). */
function KeywordInput({ t, value, disabled, onChange }: { t: T; value: string | undefined; disabled: boolean; onChange(next: string | undefined): void }) {
  return (
    <input type="text" value={value ?? ""} disabled={disabled} maxLength={100} placeholder={t("mrnoteWorkspace.agents.keywordLabel")} aria-label={t("mrnoteWorkspace.agents.keywordLabel")}
      data-testid="agent-trigger-keyword" onChange={(event) => onChange(event.target.value || undefined)} />
  );
}

/** Find a page or database to grant: a search box over the person's own, in a small card under the button. */
function GrantPicker({ t, held, home, onPick, onClose }: { t: T; held: ReadonlySet<string>; home?: string | null; onPick(option: GrantOption): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<GrantOption[] | null>(null);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {

    const timer = setTimeout(() => { void grantOptions(query, home).then(setOptions).catch(() => setOptions([])); }, query ? 180 : 0);
    return () => clearTimeout(timer);
  }, [query, home]);
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [onClose]);
  const shown = (options ?? []).filter((option) => !held.has(`${option.type}:${option.id}`)).slice(0, 12);
  return (
    <div ref={box} className={styles.picker} data-testid="agent-grant-picker">
      <input type="search" autoFocus value={query} placeholder={t("mrnoteWorkspace.agents.findPage")} data-testid="agent-grant-search"
        onChange={(event) => { setQuery(event.target.value); setActive(0); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
          if (event.key === "ArrowDown") { event.preventDefault(); setActive((held) => Math.min(shown.length - 1, held + 1)); }
          if (event.key === "ArrowUp") { event.preventDefault(); setActive((held) => Math.max(0, held - 1)); }
          if (event.key === "Enter" && shown[active]) { event.preventDefault(); onPick(shown[active]); }
        }} />
      <div className={styles.pickerList} role="listbox">
        {options === null ? <div className={styles.muted}>…</div> : shown.length === 0 ? <div className={styles.muted}>{t("mrnoteWorkspace.agents.mentionNone")}</div> : shown.map((option, index) => (
          <button key={`${option.type}:${option.id}`} type="button" role="option" aria-selected={index === active} className={styles.pickerItem} data-active={index === active || undefined}
            data-testid="agent-grant-option" onMouseEnter={() => setActive(index)} onClick={() => onPick(option)}>
            <span className={styles.rowIcon} aria-hidden><ConceptArtwork kind={grantArt(option.type)} /></span>
            <span className={styles.pickerLabel}>{option.title}</span>
            <span className={styles.muted}>{option.elsewhere && option.notebook_title ? `${option.notebook_title} · ` : ""}{t(`mrnoteWorkspace.agents.grantType.${option.type}`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function GrantLabel({ t, grant, home }: { t: T; grant: AgentGrant; home: string | null }) {
  const open = useOpenAgentPage();
  const target = grant.lost ? null : grantOpenTarget(grant, home);
  const name = grantName(t, grant);
  const note = grant.available === false ? t("mrnoteWorkspace.agents.unavailable") : grant.lost ? t("mrnoteWorkspace.agents.grantLost") : null;
  return (
    <span className={styles.listLabel} data-elsewhere={grant.elsewhere || undefined} data-lost={grant.lost || undefined}>
      {target ? (
        <button type="button" className={styles.grantOpen} title={t("mrnoteWorkspace.agents.grantOpen", { title: name })} data-testid="agent-grant-open"
          onClick={() => open({ ...target, title: grant.title ?? "" })}>{name}</button>
      ) : name}
      {note ? <span className={styles.muted}> · {note}</span> : null}
    </span>
  );
}

function DomainChips({ t, domains, disabled, onChange }: { t: T; domains: readonly string[]; disabled: boolean; onChange(next: string[]): void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const add = () => {
    const domain = text.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
    if (!domain) return;
    if (!/^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) { setBad(true); return; }
    if (!domains.includes(domain)) onChange([...domains, domain]);
    setText("");
    setBad(false);
  };
  return (
    <div className={styles.chips} data-bad={bad || undefined}>
      {domains.map((domain) => (
        <span key={domain} className={styles.chip}>
          {domain}
          {!disabled && <button type="button" aria-label={t("mrnoteWorkspace.agents.remove")} onClick={() => onChange(domains.filter((item) => item !== domain))}><X size={11} aria-hidden /></button>}
        </span>
      ))}
      {!disabled && (
        <input type="text" value={text} placeholder={t("mrnoteWorkspace.agents.trustedPlaceholder")} aria-label={t("mrnoteWorkspace.agents.trusted")} data-testid="agent-trusted-input"
          onChange={(event) => { setText(event.target.value); setBad(false); }} onBlur={add}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(); } }} />
      )}
    </div>
  );
}

export interface AgentSettingsPageProps {
  t: T;
  form: AgentForm;
  onChange(patch: Partial<AgentForm>): void;
  disabled?: boolean;
  /** The cards the last assistant turn changed (each glows once). */
  changed?: ReadonlySet<string>;
  /** The saved agent (absent while it is a new one): Run now, its next run, the agents it may call. */
  agent?: Agent | null;
  onRunNow?(): void;
  /** A trial run: every write only proposed. */
  onTrialRun?(): void;
  /** Present while changes are not saved: Run now runs the saved version; this saves, then runs. */
  onSaveThenRun?(): void;
  /** Under the four cards: versions and sharing (a saved agent's). */
  footer?: ReactNode;
  /** The notebook the agent lives in: its folders for a folder trigger. */
  notebookId?: string | null;
}

export function AgentSettingsPage({ t, form, onChange, disabled = false, changed, agent, onRunNow, onTrialRun, onSaveThenRun, footer, notebookId }: AgentSettingsPageProps) {
  const [menu, setMenu] = useState<Menu>(null);
  const [iconOpen, setIconOpen] = useState(false);
  const iconPresence = useMenuPresence(iconOpen);
  const iconHost = useRef<HTMLDivElement | null>(null);
  const [picking, setPicking] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [fresh, setFresh] = useState<number | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const models = useChatModels();
  useEffect(() => { void listAgents().then(setAgents).catch(() => setAgents([])); }, []);
  useEffect(() => {
    if (!iconOpen) return undefined;
    const away = (event: PointerEvent) => { if (!iconHost.current?.contains(event.target as Node)) setIconOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setIconOpen(false); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", escape); };
  }, [iconOpen]);

  const options: AgentOptions = { ...DEFAULT_AGENT_OPTIONS, ...(form.options ?? {}) };
  const setOptions = (patch: Partial<AgentOptions>) => onChange({ options: { ...options, ...patch } });
  const databases = form.access.filter((grant) => grant.type === "database");
  const pages = form.access.filter((grant) => grant.type === "page");
  const folders = useFolders(notebookId ?? undefined, form.triggers.some((trigger) => trigger.type === "page_in_folder"));

  const home = agent?.notebook_id ?? notebookId ?? null;
  const held = useMemo(() => new Set(form.access.map((grant) => `${grant.type}:${grant.id}`)), [form.access]);
  const mention = form.triggers.some((trigger) => trigger.type === "mention");
  const others = form.triggers.map((trigger, index) => ({ trigger, index })).filter(({ trigger }) => trigger.type !== "mention");
  const name = form.name.trim() || t("mrnoteWorkspace.agents.untitled");
  const callable = options.callable_agents;
  const callableAgents = (callable ?? []).map((id) => agents.find((item) => item.id === id) ?? { id, name: id, icon: "" } as Pick<Agent, "id" | "name" | "icon">);

  const addTrigger = (type: AgentTriggerType) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const next: AgentTrigger = type === "schedule" ? { type, every: "day", at: "09:00", tz: zone }
      : DATABASE_TRIGGER_TYPES.includes(type) ? { type, database_id: databases[0]?.id }
      : type === "page_updated" ? { type, debounce_seconds: 120, ...(pages[0] ? { page_id: pages[0].id } : databases[0] ? { database_id: databases[0].id } : {}) }
      : type === "calendar_event_starting" ? { type, minutes_before: 15 }
      : type === "connector_event" ? { type, provider: "slack", event: "message" }
      : type === "calendar_event_changed" ? { type, changes: ["created", "updated", "cancelled"] }
      : { type };
    setFresh(form.triggers.length);
    onChange({ triggers: [...form.triggers, next] });
  };
  const triggerMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    const noDatabase = databases.length === 0 ? t("mrnoteWorkspace.agents.needDatabase") : undefined;
    setMenu({
      ...anchor(event), label: t("mrnoteWorkspace.agents.addTrigger"), testId: "agent-add-trigger-menu",
      entries: [
        { id: "schedule", label: t("mrnoteWorkspace.agents.triggerType.schedule"), icon: <ConceptArtwork kind="schedule" className={styles.menuArt} />, onSelect: () => addTrigger("schedule"), testId: "agent-add-trigger-schedule" },
        {
          id: "database", label: t("mrnoteWorkspace.agents.triggerGroup.database"), icon: <ConceptArtwork kind="database" className={styles.menuArt} />, onSelect: () => undefined, testId: "agent-add-trigger-database",
          submenu: DATABASE_TRIGGER_TYPES.map((type) => ({ id: type, label: t(`mrnoteWorkspace.agents.triggerType.${type}`), disabled: Boolean(noDatabase), disabledReason: noDatabase, onSelect: () => addTrigger(type), testId: `agent-add-trigger-${type}` })),
        },
        {
          id: "page", label: t("mrnoteWorkspace.agents.triggerGroup.page"), icon: <ConceptArtwork kind="page" className={styles.menuArt} />, onSelect: () => undefined, testId: "agent-add-trigger-page",
          submenu: [
            { id: "page_updated", label: t("mrnoteWorkspace.agents.triggerType.page_updated"), disabled: pages.length + databases.length === 0, disabledReason: t("mrnoteWorkspace.agents.needPage"),
              onSelect: () => addTrigger("page_updated"), testId: "agent-add-trigger-page_updated" },
            { id: "page_in_folder", label: t("mrnoteWorkspace.agents.triggerType.page_in_folder"), onSelect: () => addTrigger("page_in_folder"), testId: "agent-add-trigger-page_in_folder" },
          ],
        },
        { id: "comment", label: t("mrnoteWorkspace.agents.triggerType.comment"), icon: <ConceptArtwork kind="comment" className={styles.menuArt} />, onSelect: () => addTrigger("comment"), testId: "agent-add-trigger-comment" },
        { id: "meeting", label: t("mrnoteWorkspace.agents.triggerType.meeting_notes_finished"), icon: <ConceptArtwork kind="meeting" className={styles.menuArt} />, onSelect: () => addTrigger("meeting_notes_finished"), testId: "agent-add-trigger-meeting" },
        { id: "calendar", label: t("mrnoteWorkspace.agents.triggerType.calendar_event_starting"), icon: <ConceptArtwork kind="schedule" className={styles.menuArt} />, onSelect: () => addTrigger("calendar_event_starting"), testId: "agent-add-trigger-calendar" },
        { id: "calendar-changed", label: t("mrnoteWorkspace.agents.triggerType.calendar_event_changed"), icon: <ConceptArtwork kind="schedule" className={styles.menuArt} />, onSelect: () => addTrigger("calendar_event_changed"), testId: "agent-add-trigger-calendar-changed" },
        // B14: an event from a connected app (Slack: a message, a reaction, an @; GitHub; Linear)
        { id: "connector", label: t("mrnoteWorkspace.agents.triggerType.connector_event"), icon: <ConceptArtwork kind="event" className={styles.menuArt} />, onSelect: () => addTrigger("connector_event"), testId: "agent-add-trigger-connector" },
        { id: "sep", separator: true },
        {
          id: "webhook", label: t("mrnoteWorkspace.agents.triggerType.webhook"), icon: <ConceptArtwork kind="webhook" className={styles.menuArt} />,
          disabled: form.triggers.some((trigger) => trigger.type === "webhook"), onSelect: () => addTrigger("webhook"), testId: "agent-add-trigger-webhook",
        },
      ],
    });
  };
  const levelMenu = (event: React.MouseEvent<HTMLButtonElement>, index: number) => {
    const grant = form.access[index];
    setMenu({
      ...anchor(event, 180), label: t("mrnoteWorkspace.agents.accessLevel"), testId: "agent-level-menu",
      entries: [
        // B19: more than view takes full access to it (a grant already at edit stays as another set it)
        { id: "edit", label: t("mrnoteWorkspace.agents.level.edit"), checked: grant.level === "edit", disabled: grant.level !== "edit" && grant.full === false,
          disabledReason: t("mrnoteWorkspace.agents.level.editNeedsFull"),
          onSelect: () => onChange({ access: form.access.map((item, at) => (at === index ? { ...item, level: "edit" } : item)) }), testId: "agent-level-edit" },

        ...(grant.type === "notebook" ? [{ id: "create", label: t("mrnoteWorkspace.agents.level.create"), checked: grant.level === "create", disabled: grant.level !== "create" && grant.full === false,
          disabledReason: t("mrnoteWorkspace.agents.level.editNeedsFull"),
          onSelect: () => onChange({ access: form.access.map((item, at) => (at === index ? { ...item, level: "create" as const } : item)) }), testId: "agent-level-create" }] : []),

        ...(grant.type === "page" || grant.type === "database" ? [{ id: "comment", label: t("mrnoteWorkspace.agents.level.comment"), checked: grant.level === "comment", disabled: grant.level !== "comment" && grant.full === false,
          disabledReason: t("mrnoteWorkspace.agents.level.editNeedsFull"),
          onSelect: () => onChange({ access: form.access.map((item, at) => (at === index ? { ...item, level: "comment" as const } : item)) }), testId: "agent-level-comment" }] : []),
        { id: "read", label: t("mrnoteWorkspace.agents.level.read"), checked: grant.level === "read", onSelect: () => onChange({ access: form.access.map((item, at) => (at === index ? { ...item, level: "read" } : item)) }), testId: "agent-level-read" },
        { id: "sep", separator: true },
        { id: "none", label: t("mrnoteWorkspace.agents.level.none"), danger: true, onSelect: () => onChange({ access: form.access.filter((_item, at) => at !== index), triggers: form.triggers.filter((trigger) => trigger.database_id !== grant.id) }), testId: "agent-level-none" },
      ],
    });
  };
  const agentMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    const candidates = agents.filter((item) => item.id !== agent?.id && !(callable ?? []).includes(item.id));
    setMenu({
      ...anchor(event), label: t("mrnoteWorkspace.agents.addAgent"), testId: "agent-callable-menu",
      entries: candidates.length === 0
        ? [{ id: "none", label: t("mrnoteWorkspace.agents.noOtherAgents"), disabled: true, onSelect: () => undefined }]
        : candidates.map((item) => ({
          id: item.id, label: item.name, icon: <AgentIcon icon={item.icon} className={styles.menuArt} />,
          onSelect: () => setOptions({ callable_agents: [...(callable ?? []), item.id] }), testId: "agent-callable-option",
        })),
    });
  };

  return (
    <div className={styles.page} data-testid="agent-settings-page">
      <div className={styles.identity} data-changed={changed?.has("identity") || undefined}>
        <div ref={iconHost} className={styles.iconHost}>
          <button type="button" className={styles.bigIcon} aria-label={t("mrnoteWorkspace.agents.icon")} aria-expanded={iconOpen} disabled={disabled}
            data-testid="agent-icon" onClick={() => setIconOpen((open) => !open)}>
            <AgentIcon icon={form.icon} className={styles.bigArt} />
          </button>
          {iconPresence.mounted && (
            <div className={styles.iconMenu} data-state={iconPresence.state} role="dialog" aria-label={t("mrnoteWorkspace.agents.icon")}>
              <div className={styles.artGrid} data-testid="agent-icon-choices">
                {AGENT_ICON_KINDS.map((kind) => (
                  <button key={kind} type="button" className={styles.artChoice} aria-pressed={agentIconKind(form.icon) === kind} aria-label={kind}
                    onClick={() => { onChange({ icon: agentIconValue(kind) }); setIconOpen(false); }} data-testid={`agent-icon-${kind}`}>
                    <ConceptArtwork kind={kind} />
                  </button>
                ))}
              </div>
              {form.icon ? (
                <button type="button" className={styles.linkButton} data-testid="agent-icon-remove" onClick={() => { onChange({ icon: "" }); setIconOpen(false); }}>
                  {t("mrnoteWorkspace.agents.remove")}
                </button>
              ) : null}
            </div>
          )}
        </div>
        <div className={styles.identityText}>
          <input type="text" className={styles.title} value={form.name} maxLength={120} disabled={disabled} placeholder={t("mrnoteWorkspace.agents.untitled")}
            aria-label={t("mrnoteWorkspace.agents.name")} data-testid="agent-name" onChange={(event) => onChange({ name: event.target.value })} />
          <input type="text" className={styles.description} value={form.description} maxLength={500} disabled={disabled} placeholder={t("mrnoteWorkspace.agents.descriptionPlaceholder")}
            aria-label={t("mrnoteWorkspace.agents.description")} data-testid="agent-description" onChange={(event) => onChange({ description: event.target.value })} />
        </div>
      </div>

      <Card id="triggers" title={t("mrnoteWorkspace.agents.card.triggers")} lead={t("mrnoteWorkspace.agents.card.triggersLead")} changed={changed?.has("triggers")} testId="agent-cfg-triggers">
        <div className={styles.row}>
          <div className={styles.rowMain}>
            <button type="button" className={styles.runNow} disabled={!agent || !onRunNow || disabled} onClick={onRunNow} data-testid="agent-run-now"
              title={agent ? undefined : t("mrnoteWorkspace.agents.runAfterSave")}>
              <Play size={13} aria-hidden /><span>{t("mrnoteWorkspace.agents.runNow")}</span>
            </button>
            {agent && onTrialRun ? (
              <button type="button" className={styles.runNow} disabled={disabled} onClick={onTrialRun} data-testid="agent-trial-run" title={t("mrnoteWorkspace.agents.dryRun.hint")}>
                <Eye size={13} aria-hidden /><span>{t("mrnoteWorkspace.agents.dryRun.button")}</span>
              </button>
            ) : null}
            {!agent ? <span className={styles.muted}>{t("mrnoteWorkspace.agents.runAfterSave")}</span> : agent.next_run_at ? <span className={styles.muted}>{t("mrnoteWorkspace.agents.nextRun", { when: new Date(agent.next_run_at).toLocaleString() })}</span> : null}
          </div>
        </div>
        {onSaveThenRun ? (
          <div className={styles.runSaved} role="note" data-testid="agent-run-saved-note">
            <span>{t("mrnoteWorkspace.agents.runsSavedVersion")}</span>
            <button type="button" className={styles.linkButton} disabled={disabled} onClick={onSaveThenRun} data-testid="agent-save-then-run">{t("mrnoteWorkspace.agents.saveThenRun")}</button>
          </div>
        ) : null}
        <Row icon={<ConceptArtwork kind="chat" />} title={t("mrnoteWorkspace.agents.chatTrigger", { name })} hint={t("mrnoteWorkspace.agents.chatTriggerHint")} testId="agent-trigger-chat" />
        <Row icon={<ConceptArtwork kind="mention" />} title={t("mrnoteWorkspace.agents.trigger.mention")} hint={t("mrnoteWorkspace.agents.mentionHint")} testId="agent-trigger-mention"
          end={<Switch checked={mention} disabled={disabled} label={t("mrnoteWorkspace.agents.trigger.mention")} testId="agent-mention-switch"
            onChange={(on) => onChange({ triggers: on ? [...form.triggers, { type: "mention" }] : form.triggers.filter((trigger) => trigger.type !== "mention") })} />} />
        {others.map(({ trigger, index }) => (
          <TriggerItem key={`${index}:${trigger.type}`} agentId={agent?.id ?? null} t={t} trigger={trigger} databases={databases} pages={pages} folders={folders} disabled={disabled} startOpen={fresh === index}
            onChange={(next) => onChange({ triggers: form.triggers.map((item, at) => (at === index ? next : item)) })}
            onRemove={() => onChange({ triggers: form.triggers.filter((_item, at) => at !== index) })} />
        ))}
        {!disabled && <div className={styles.addRow}><AddButton label={t("mrnoteWorkspace.agents.addTriggerButton")} onClick={triggerMenu} testId="agent-add-trigger" /></div>}
      </Card>

      <Card id="instructions" title={t("mrnoteWorkspace.agents.instructions")} lead={t("mrnoteWorkspace.agents.card.instructionsLead")} changed={changed?.has("instructions")} testId="agent-cfg-instructions">
        <InstructionsEditor t={t} value={form.instructions} disabled={disabled} placeholder={t("mrnoteWorkspace.agents.instructionsSlash")} testId="agent-instructions"
          onChange={(instructions) => onChange({ instructions })} />
        <div className={styles.cardNote}><Lock size={12} aria-hidden />{t("mrnoteWorkspace.agents.linksGrantNothing")}</div>
      </Card>

      <Card id="access" title={t("mrnoteWorkspace.agents.toolsAndAccess")} lead={t("mrnoteWorkspace.agents.card.accessLead")} changed={changed?.has("access")} testId="agent-cfg-access">
        <Row icon={<ConceptArtwork kind="web" />} title={t("mrnoteWorkspace.agents.web")} hint={t("mrnoteWorkspace.agents.webHint")}
          end={<Switch checked={form.web_access} disabled={disabled} label={t("mrnoteWorkspace.agents.web")} testId="agent-web" onChange={(web_access) => onChange({ web_access })} />} />
        <Row icon={<ConceptArtwork kind="page" />} title={t("mrnoteWorkspace.agents.pagesAndDatabases")} hint={form.access.length === 0 ? t("mrnoteWorkspace.agents.accessNone") : t("mrnoteWorkspace.agents.accessHint")} testId="agent-access-group">
          <div className={styles.list}>
            {form.access.map((grant, index) => (
              <div key={`${grant.type}:${grant.id}`} className={styles.listRow} data-testid="agent-grant" data-unavailable={grant.available === false || undefined}>
                <span className={styles.rowIcon} aria-hidden><ConceptArtwork kind={grantArt(grant.type)} /></span>
                <GrantLabel t={t} grant={grant} home={home} />
                {grant.namesake_here && !disabled ? (
                  <span className={`${styles.muted} ${styles.grantNote}`} data-testid="agent-grant-namesake">
                    {t("mrnoteWorkspace.agents.namesakeHere", { title: grant.namesake_here.title })}{" "}
                    <button type="button" className={styles.grantOpen} data-testid="agent-grant-use-namesake"
                      onClick={() => {
                        const here = grant.namesake_here!;
                        // the same level, on the one of this workspace; the other workspace's goes
                        onChange({ access: form.access.map((item, at) => (at === index ? {
                          type: here.type, id: here.id, title: here.title, available: true,
                          level: here.type === "database" && item.level === "create" ? "edit" as const : item.level,
                        } : item)) });
                      }}>{t("mrnoteWorkspace.agents.useNamesake")}</button>
                  </span>
                ) : null}
                <label className={styles.muted} title={t("mrnoteWorkspace.agents.through.hint")} data-testid="agent-grant-through">
                  <Checkbox checked={Boolean(grant.through || grant.through_by)} disabled={disabled}
                    onChange={(event) => onChange({ access: form.access.map((item, at) => (at === index ? { ...item, through: event.target.checked, through_by: event.target.checked ? item.through_by : null } : item)) })} />
                  {" "}{t("mrnoteWorkspace.agents.through.label")}
                </label>
                <button type="button" className={styles.level} disabled={disabled} onClick={(event) => levelMenu(event, index)} data-testid="agent-grant-level" aria-haspopup="menu">
                  {t(`mrnoteWorkspace.agents.level.${grant.level}`)}<ChevronDown size={12} aria-hidden />
                </button>
              </div>
            ))}
            {!disabled && (
              <div className={styles.pickerHost}>
                <AddButton label={t("mrnoteWorkspace.agents.addPage")} onClick={() => setPicking(true)} testId="agent-grant-add" />
                {picking && <GrantPicker t={t} held={held} home={home} onClose={() => setPicking(false)}
                  onPick={(option) => {
                    const where = option.elsewhere ? { elsewhere: true, notebook_id: option.notebook_id, notebook_title: option.notebook_title } : {};
                    onChange({ access: [...form.access, { type: option.type, id: option.id, level: "read", title: option.title, available: true, full: option.full, page_id: option.page_id, ...where }] });
                    setPicking(false);
                  }} />}
              </div>
            )}
          </div>
        </Row>
        <Row icon={<ConceptArtwork kind="agents" />} title={t("mrnoteWorkspace.agents.callable")} hint={callable === undefined ? t("mrnoteWorkspace.agents.callableAny") : callable.length === 0 ? t("mrnoteWorkspace.agents.callableNone") : t("mrnoteWorkspace.agents.callableHint")} testId="agent-callable">
          <div className={styles.list}>
            {callableAgents.map((item) => (
              <div key={item.id} className={styles.listRow} data-testid="agent-callable-row">
                <span className={styles.rowIcon} aria-hidden><AgentIcon icon={item.icon} /></span>
                <span className={styles.listLabel}>{item.name}</span>
                {!disabled && <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} onClick={() => setOptions({ callable_agents: (callable ?? []).filter((id) => id !== item.id) })}><X size={13} aria-hidden /></button>}
              </div>
            ))}
            {!disabled && <AddButton label={t("mrnoteWorkspace.agents.addAgent")} onClick={agentMenu} testId="agent-callable-add" />}
          </div>
        </Row>
        <Row icon={<ConceptArtwork kind="send" />} title={t("mrnoteWorkspace.agents.httpRequests")}
          hint={options.trusted_domains.length === 0 ? t("mrnoteWorkspace.agents.httpNeedsTrusted") : t(options.http_auto ? "mrnoteWorkspace.agents.httpAutoOn" : "mrnoteWorkspace.agents.httpAutoOff", { domains: options.trusted_domains.join(", ") })}
          end={<Switch checked={Boolean(options.http_auto)} disabled={disabled || options.trusted_domains.length === 0} label={t("mrnoteWorkspace.agents.httpAuto")} testId="agent-http-auto" onChange={(http_auto) => setOptions({ http_auto })} />}
          testId="agent-http" />
        <Row icon={<ConceptArtwork kind="connection" />} title={t("mrnoteWorkspace.agents.connections")} hint={t("mrnoteWorkspace.agents.connectionsHint")} testId="agent-connections">
          <AgentConnections t={t} connections={options.connections ?? []} disabled={disabled} onChange={(connections) => setOptions({ connections })}
            sites={options.browser_sites ?? []} onSites={(browser_sites) => setOptions({ browser_sites })}
            onWebhook={() => addTrigger("webhook")} hasWebhook={form.triggers.some((trigger) => trigger.type === "webhook")}
            accounts={options.accounts ?? []} onAccounts={(accounts) => setOptions({ accounts })}
            lend={options.lend} onLend={agent?.your_level === "owner" || !agent ? (lend) => setOptions({ lend }) : undefined} />
        </Row>
      </Card>

      <Card id="advanced" title={t("mrnoteWorkspace.agents.card.advanced")} lead={t("mrnoteWorkspace.agents.card.advancedLead")} changed={changed?.has("advanced")} testId="agent-cfg-advanced">
        <Row icon={<ConceptArtwork kind="memory" />} title={t("mrnoteWorkspace.agents.memory")} hint={t("mrnoteWorkspace.agents.memoryHint")}
          end={(
            <>
              {agent && form.memory_enabled ? (
                <button type="button" className={styles.level} onClick={() => setMemoryOpen(true)} data-testid="agent-memory-open">{t("mrnoteWorkspace.agents.memoryOpen")}</button>
              ) : null}
              <Switch checked={Boolean(form.memory_enabled)} disabled={disabled} label={t("mrnoteWorkspace.agents.memory")} testId="agent-memory" onChange={(memory_enabled) => onChange({ memory_enabled })} />
            </>
          )} />
        {memoryOpen && agent ? <AgentMemoryDialog t={t} agentId={agent.id} canEdit={!disabled} onClose={() => setMemoryOpen(false)} /> : null}
        <Row icon={<ConceptArtwork kind="shield" />} title={t("mrnoteWorkspace.agents.skipApprovals")} hint={t(form.approval_mode === "ask" ? "mrnoteWorkspace.agents.approval.ask" : form.approval_mode === "auto" ? "mrnoteWorkspace.agents.approval.everything" : "mrnoteWorkspace.agents.approval.external")}
          end={<Switch checked={form.approval_mode === "auto"} disabled={disabled} label={t("mrnoteWorkspace.agents.skipApprovals")} testId="agent-approval"
            onChange={(on) => onChange({ approval_mode: on ? "auto" : "external" })} />} />
        <Row icon={<ConceptArtwork kind="people" />} title={t("mrnoteWorkspace.agents.shareTranscripts")} hint={t("mrnoteWorkspace.agents.shareTranscriptsHint")}
          end={<Switch checked={options.share_transcripts} disabled={disabled} label={t("mrnoteWorkspace.agents.shareTranscripts")} testId="agent-share-transcripts" onChange={(share_transcripts) => setOptions({ share_transcripts })} />} />
        <Row icon={<ConceptArtwork kind="link" />} title={t("mrnoteWorkspace.agents.trusted")} hint={t(form.web_access ? "mrnoteWorkspace.agents.trustedHint" : "mrnoteWorkspace.agents.needsWeb")} testId="agent-trusted">
          <DomainChips t={t} domains={options.trusted_domains} disabled={disabled} onChange={(trusted_domains) => setOptions({ trusted_domains })} />
        </Row>
        <Row icon={<ConceptArtwork kind="web" />} title={t("mrnoteWorkspace.agents.allowAllUrls")} hint={t("mrnoteWorkspace.agents.allowAllUrlsHint")}
          end={<Switch checked={options.allow_all_urls} disabled={disabled} label={t("mrnoteWorkspace.agents.allowAllUrls")} testId="agent-allow-all" onChange={(allow_all_urls) => setOptions({ allow_all_urls })} />} />
        <Row icon={<ConceptArtwork kind="gauge" />} title={t("mrnoteWorkspace.agents.runLimits")} hint={t("mrnoteWorkspace.agents.runLimitsHint")} testId="agent-limits">
          <div className={styles.limits}>
            <label><span>{t("mrnoteWorkspace.agents.limitSteps")}</span>
              <NumberField min={1} max={50} value={options.max_steps} disabled={disabled} data-testid="agent-max-steps"
                onChange={(event) => setOptions({ max_steps: Math.min(50, Math.max(1, Math.round(Number(event.target.value) || 1))) })} /></label>
            <label><span>{t("mrnoteWorkspace.agents.limitMinutes")}</span>
              <NumberField min={1} max={120} value={options.max_minutes} disabled={disabled} data-testid="agent-max-minutes"
                onChange={(event) => setOptions({ max_minutes: Math.min(120, Math.max(1, Math.round(Number(event.target.value) || 1))) })} /></label>
            <label><span>{t("mrnoteWorkspace.agents.limitBatchRows")}</span>
              <NumberField min={1} max={500} value={options.max_batch_rows ?? 50} disabled={disabled} data-testid="agent-max-batch-rows"
                onChange={(event) => setOptions({ max_batch_rows: Math.min(500, Math.max(1, Math.round(Number(event.target.value) || 1))) })} /></label>
          </div>
        </Row>
        <Row icon={<ConceptArtwork kind="spark" />} title={t("mrnoteWorkspace.agents.model")} hint={t("mrnoteWorkspace.agents.modelHint")}
          end={<ChatModelPicker value={form.model ?? AUTO_CHAT_MODEL} options={models} disabled={disabled || models.length === 0} autoValue={AUTO_CHAT_MODEL}
            autoLabel={t("ai.chatModel.auto")} unavailableSuffix={t("ai.chatModel.unavailableSuffix")} ariaLabel={t("ai.chatModel.label")} hint={t("ai.chatModel.hint")}
            onChange={(value) => onChange({ model: value === AUTO_CHAT_MODEL ? null : value })} />} />
      </Card>

      {footer ? <section className={styles.block} data-section="versions">{footer}</section> : null}
      {menu && <PointerContextMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onClose={() => setMenu(null)} testId={menu.testId} />}
    </div>
  );
}
