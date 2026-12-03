"use client";

















/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { apiGet } from "@/lib/api";
import { autofillColumnId, isTableDatabase } from "@/lib/databases/ai-column";
import { getDatabase, listDatabases } from "@/lib/databases/api";
import type { DatabaseProperty } from "@/lib/databases/types";
import { listAgents } from "@/lib/mrnote-workspace/agents";
import { useDatabasePeople } from "@/components/databases/cells";

import styles from "./AutomationsDialog.module.css";
import { Checkbox, Select } from "@/components/ui/FieldControls";

export type AutomationAction = { readonly type: string } & Record<string, unknown>;
export type ActionKind = "set_property" | "add_record" | "edit_records" | "notify" | "webhook" | "duplicate_page" | "define_variable" | "run_agent"
  | "show_confirmation" | "open_page" | "ai_fill" | "send_mail" | "slack" | "run_commands" | "run_macro" | "run_script";
export const ACTIONS: readonly ActionKind[] = ["set_property", "add_record", "edit_records", "notify", "webhook", "duplicate_page", "define_variable", "run_agent", "ai_fill", "send_mail", "slack", "run_commands", "run_macro"];
/** The kinds that run on the table's workbook (DESIGN-13 3.2 A3): offered with a database only. */
export const WORKBOOK_ACTIONS: readonly ActionKind[] = ["run_commands", "run_macro", "run_script"];
/** The kinds that act on the row that started the run: a schedule, which starts from none, offers neither. */
export const ROW_ACTIONS: readonly ActionKind[] = ["set_property", "ai_fill"];
const OPEN_TARGETS = ["record", "created", "page", "url"] as const;
const READ_ONLY_TYPES = new Set(["formula", "rollup", "created_time", "last_edited_time", "created_by", "last_edited_by", "unique_id", "button"]);
const OFFICE_PAGE_TYPES = new Set(["document", "spreadsheet", "presentation", "pdf"]);
const MAX_ACTIONS = 20;

type T = ReturnType<typeof useTranslations>;
type Person = { id: string; name: string };

export function without<V extends object>(value: V, ...keys: string[]): Partial<V> {
  const out = { ...value } as Record<string, unknown>;
  for (const key of keys) delete out[key];
  return out as Partial<V>;
}

// ── a value of a property, picked as the property's own cells pick it ───────────────────────────────────

export function ValueInput({ property, value, onChange, people, t, insertables }: {
  readonly property: DatabaseProperty | undefined;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
  readonly people: ReadonlyArray<{ id: string; name: string }>;
  readonly t: T;
  readonly insertables: readonly string[];
}) {
  const type = property?.type ?? "text";
  const label = property?.name ?? t("mrnoteWorkspace.workspace.auto.value");
  if (type === "select" || type === "status" || type === "multi_select") {
    const options = property?.config?.options ?? [];
    const current = Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
    return (
      <Select className={styles.input} aria-label={label} value={current} data-testid="automation-value"
        onChange={(event) => onChange(type === "multi_select" ? (event.target.value ? [event.target.value] : []) : event.target.value)}>
        <option value="">{t("mrnoteWorkspace.workspace.auto.empty_value")}</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </Select>
    );
  }
  if (type === "checkbox") {
    return (
      <Select className={styles.input} aria-label={label} value={value === true ? "true" : "false"} data-testid="automation-value"
        onChange={(event) => onChange(event.target.value === "true")}>
        <option value="true">{t("mrnoteWorkspace.workspace.auto.checked")}</option>
        <option value="false">{t("mrnoteWorkspace.workspace.auto.unchecked")}</option>
      </Select>
    );
  }
  if (type === "person") {
    const current = Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
    return (
      <Select className={styles.input} aria-label={label} value={current} data-testid="automation-value"
        onChange={(event) => onChange(event.target.value ? [event.target.value] : [])}>
        <option value="">{t("mrnoteWorkspace.workspace.auto.empty_value")}</option>
        {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </Select>
    );
  }
  if (type === "date") {
    const text = value && typeof value === "object" ? String((value as { start?: string }).start ?? "") : String(value ?? "");
    const templated = text.includes("{{");
    return templated ? (
      <TextWithInsert value={text} onChange={(next) => onChange(next)} label={label} insertables={insertables} t={t} />
    ) : (
      <span className={styles.inline}>
        <input className={styles.input} type="date" aria-label={label} value={text.slice(0, 10)} data-testid="automation-value"
          onChange={(event) => onChange(event.target.value ? { start: event.target.value } : null)} />
        <button type="button" className={styles.textButton} onClick={() => onChange("{{now}}")}>{t("mrnoteWorkspace.workspace.auto.today")}</button>
      </span>
    );
  }
  return <TextWithInsert value={value == null ? "" : String(value)} onChange={onChange} label={label} insertables={insertables} t={t} number={type === "number"} />;
}

export function TextWithInsert({ value, onChange, label, insertables, t, number = false, placeholder }: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
  readonly insertables: readonly string[];
  readonly t: T;
  readonly number?: boolean;
  readonly placeholder?: string;
}) {
  return (
    <span className={styles.inline}>
      <input className={styles.input} aria-label={label} placeholder={placeholder ?? t("mrnoteWorkspace.workspace.auto.value")} value={value} data-testid="automation-value"
        inputMode={number ? "decimal" : undefined} onChange={(event) => onChange(event.target.value)} />
      {insertables.length > 0 ? (
        <Select className={styles.insert} aria-label={t("mrnoteWorkspace.workspace.auto.insert")} title={t("mrnoteWorkspace.workspace.auto.insert")} value=""
          onChange={(event) => { if (event.target.value) onChange(`${value}{{${event.target.value}}}`); }}>
          <option value="">{"{{ }}"}</option>
          {insertables.map((item) => <option key={item} value={item}>{item}</option>)}
        </Select>
      ) : null}
    </span>
  );
}

/** Rows of "property = value" (set a property, a new record's values, the values written to matching records). */
function ValuesEditor({ properties, values, onChange, people, t, insertables }: {
  readonly properties: readonly DatabaseProperty[];
  readonly values: Record<string, unknown>;
  readonly onChange: (values: Record<string, unknown>) => void;
  readonly people: ReadonlyArray<{ id: string; name: string }>;
  readonly t: T;
  readonly insertables: readonly string[];
}) {
  const writable = properties.filter((prop) => !READ_ONLY_TYPES.has(prop.type));
  const entries = Object.entries(values);
  const unused = writable.filter((prop) => !(prop.id in values));
  return (
    <div className={styles.stack}>
      {entries.map(([pid, value]) => (
        <div key={pid} className={styles.row}>
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.property")} value={pid} data-testid="automation-property"
            onChange={(event) => {
              const next: Record<string, unknown> = {};
              for (const [key, item] of entries) next[key === pid ? event.target.value : key] = key === pid ? "" : item;
              onChange(next);
            }}>
            {writable.filter((prop) => prop.id === pid || !(prop.id in values)).map((prop) => <option key={prop.id} value={prop.id}>{prop.name}</option>)}
          </Select>
          <ValueInput property={writable.find((prop) => prop.id === pid)} value={value} people={people} t={t} insertables={insertables}
            onChange={(next) => onChange({ ...values, [pid]: next })} />
          <button type="button" className={styles.iconText} aria-label={t("mrnoteWorkspace.workspace.auto.remove")}
            onClick={() => { const next = { ...values }; delete next[pid]; onChange(next); }}>×</button>
        </div>
      ))}
      {unused.length > 0 ? (
        <button type="button" className={styles.textButton} data-testid="automation-add-value"
          onClick={() => onChange({ ...values, [unused[0].id]: "" })}>+ {t("mrnoteWorkspace.workspace.auto.addProperty")}</button>
      ) : null}
    </div>
  );
}

interface Choices {
  readonly databases: ReadonlyArray<{ id: string; title: string }>;
  /** Agents the person may hand a record to (MRAI's own action: rules pick the rows, the agent judges them). */
  readonly agents: ReadonlyArray<{ id: string; name: string }>;
  readonly pages: ReadonlyArray<{ id: string; title: string }>;
  readonly schemaOf: (databaseId: string) => readonly DatabaseProperty[];
  readonly wantSchema: (databaseId: string) => void;
  /** The database's AI properties by the id the server fills them by (a workbook table's AI column: its table column id). */
  readonly aiProperties: ReadonlyArray<{ id: string; name: string }> | null;
}

function ActionEditor({ action, onChange, properties, people, t, insertables, choices, databaseId }: {
  readonly action: AutomationAction;
  readonly onChange: (action: AutomationAction) => void;
  readonly properties: readonly DatabaseProperty[];
  readonly people: readonly Person[];
  readonly t: T;
  readonly insertables: readonly string[];
  readonly choices: Choices;
  readonly databaseId: string;
}) {
  const kind = action.type;
  const target = String(action.database_id ?? databaseId);
  useEffect(() => {
    if (kind === "add_record" || kind === "edit_records") choices.wantSchema(target);
  }, [kind, target, choices]);
  const targetProps = target === databaseId ? properties : choices.schemaOf(target);
  const values = (action.values && typeof action.values === "object" ? action.values : {}) as Record<string, unknown>;
  const databasePicker = (
    <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.database")} value={target} data-testid="automation-target"
      onChange={(event) => onChange({ ...action, database_id: event.target.value, values: {}, ...(kind === "edit_records" ? { filter: undefined } : {}) })}>
      {choices.databases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </Select>
  );
  let body: ReactNode = null;
  if (kind === "set_property") {
    body = <ValuesEditor properties={properties} values={values} people={people} t={t} insertables={insertables} onChange={(next) => onChange({ ...action, values: next })} />;
  } else if (kind === "add_record") {
    body = (
      <>
        <label className={styles.row}><span>{t("mrnoteWorkspace.workspace.auto.database")}</span>{databasePicker}</label>
        <ValuesEditor properties={targetProps} values={values} people={people} t={t} insertables={insertables} onChange={(next) => onChange({ ...action, database_id: target, values: next })} />
      </>
    );
  } else if (kind === "edit_records") {
    const filter = (action.filter && typeof action.filter === "object" ? action.filter : null) as { property?: string; op?: string; value?: unknown } | null;
    const filterProp = targetProps.find((prop) => prop.id === filter?.property);
    body = (
      <>
        <label className={styles.row}><span>{t("mrnoteWorkspace.workspace.auto.database")}</span>{databasePicker}</label>
        <div className={styles.row}>
          <span>{t("mrnoteWorkspace.workspace.auto.where")}</span>
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.where")} value={filter?.property ?? ""} data-testid="automation-filter-property"
            onChange={(event) => onChange({ ...action, database_id: target, filter: event.target.value ? { property: event.target.value, op: "eq", value: "" } : undefined })}>
            <option value="">{t("mrnoteWorkspace.workspace.auto.everyRecord")}</option>
            {targetProps.map((prop) => <option key={prop.id} value={prop.id}>{prop.name}</option>)}
          </Select>
          {filter?.property ? (
            <ValueInput property={filterProp} value={filter.value} people={people} t={t} insertables={insertables}
              onChange={(value) => onChange({ ...action, filter: { property: filter.property, op: filterProp?.type === "multi_select" || filterProp?.type === "person" ? "contains" : "eq", value: Array.isArray(value) ? value[0] : value } })} />
          ) : null}
        </div>
        <ValuesEditor properties={targetProps} values={values} people={people} t={t} insertables={insertables} onChange={(next) => onChange({ ...action, database_id: target, values: next })} />
      </>
    );
  } else if (kind === "notify") {
    const chosen = new Set(Array.isArray(action.user_ids) ? action.user_ids.map(String) : []);
    body = (
      <>
        <div className={styles.people} role="group" aria-label={t("mrnoteWorkspace.workspace.auto.people")}>
          {people.map((person) => (
            <label key={person.id} className={styles.person}>
              <Checkbox checked={chosen.has(person.id)}
                onChange={(event) => {
                  const next = new Set(chosen);
                  if (event.target.checked) next.add(person.id); else next.delete(person.id);
                  onChange({ ...action, user_ids: [...next].slice(0, 20) });
                }} />
              {person.name}
            </label>
          ))}
        </div>
        <TextWithInsert value={String(action.message ?? "")} label={t("mrnoteWorkspace.workspace.auto.message")} placeholder={t("mrnoteWorkspace.workspace.auto.message")}
          insertables={insertables} t={t} onChange={(message) => onChange({ ...action, message })} />
      </>
    );
  } else if (kind === "webhook") {
    body = (
      <input className={styles.input} type="url" placeholder={t("mrnoteWorkspace.workspace.auto.target.webhook")} aria-label={t("mrnoteWorkspace.workspace.auto.target.webhook")}
        value={String(action.url ?? "")} onChange={(event) => onChange({ ...action, url: event.target.value })} />
    );
  } else if (kind === "duplicate_page") {
    body = (
      <>
        <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.fileToCopy")} value={String(action.page_id ?? "")} data-testid="automation-page"
          onChange={(event) => onChange({ ...action, page_id: event.target.value })}>
          <option value="">{t("mrnoteWorkspace.workspace.auto.fileToCopy")}</option>
          {choices.pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}
        </Select>
        <TextWithInsert value={String(action.title ?? "")} label={t("mrnoteWorkspace.workspace.auto.copyTitle")} placeholder={t("mrnoteWorkspace.workspace.auto.copyTitle")}
          insertables={insertables} t={t} onChange={(title) => onChange({ ...action, title })} />
      </>
    );
  } else if (kind === "send_mail" || kind === "slack") {
    // sent from the person's own connected Google / Slack account (DESIGN-13 decision 4)
    const mail = kind === "send_mail";
    body = (
      <>
        <input className={styles.input} aria-label={t(mail ? "mrnoteWorkspace.workspace.auto.mailTo" : "mrnoteWorkspace.workspace.auto.slackChannel")}
          placeholder={mail ? "name@example.com" : "#general"} data-testid={mail ? "automation-mail-to" : "automation-slack-channel"}
          value={String((mail ? action.to : action.channel) ?? "")} onChange={(event) => onChange({ ...action, [mail ? "to" : "channel"]: event.target.value })} />
        {mail ? (
          <TextWithInsert value={String(action.subject ?? "")} label={t("mrnoteWorkspace.workspace.auto.mailSubject")} placeholder={t("mrnoteWorkspace.workspace.auto.mailSubject")}
            insertables={insertables} t={t} onChange={(subject) => onChange({ ...action, subject })} />
        ) : null}
        <TextWithInsert value={String((mail ? action.body : action.text) ?? "")} label={t("mrnoteWorkspace.workspace.auto.message")} placeholder={t("mrnoteWorkspace.workspace.auto.message")}
          insertables={insertables} t={t} onChange={(text) => onChange({ ...action, [mail ? "body" : "text"]: text })} />
        <p className={styles.note}>{t(mail ? "mrnoteWorkspace.workspace.auto.mailHint" : "mrnoteWorkspace.workspace.auto.slackHint")}</p>
      </>
    );
  } else if (kind === "ai_fill") {
    
    const ai = choices.aiProperties ?? properties.filter((prop) => prop.type === "ai").map((prop) => ({ id: prop.id, name: prop.name }));
    body = (
      <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.aiProperty")} value={String(action.property_id ?? "")} data-testid="automation-ai-property"
        onChange={(event) => onChange({ ...action, property_id: event.target.value })}>
        <option value="">{t("mrnoteWorkspace.workspace.auto.aiProperty")}</option>
        {ai.map((prop) => <option key={prop.id} value={prop.id}>{prop.name}</option>)}
      </Select>
    );
  } else if (kind === "run_script") {
    // DESIGN-13 3.2 A3 (a button only): one of the page's JavaScript macros, run in the presser's window
    body = (
      <input className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.scriptName")} placeholder={t("mrnoteWorkspace.workspace.auto.scriptName")}
        maxLength={200} value={String(action.macro ?? "")} data-testid="automation-script-name"
        onChange={(event) => onChange({ ...action, macro: event.target.value })} />
    );
  } else if (kind === "run_macro") {
    // DESIGN-13 3.2 A3: one of the table's sheet's recorded macros, run at the row that started the run
    body = (
      <input className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.macroName")} placeholder={t("mrnoteWorkspace.workspace.auto.macroName")}
        maxLength={255} value={String(action.macro ?? "")} data-testid="automation-macro-name"
        onChange={(event) => onChange({ ...action, macro: event.target.value })} />
    );
  } else if (kind === "run_commands") {
    // the spreadsheet editor's own commands, as the AI presses them; the text is read whenever it is a list of them
    body = (
      <>
        <textarea className={`${styles.input} ${styles.commandsInput}`} aria-label={t("mrnoteWorkspace.workspace.auto.commands")} rows={4} spellCheck={false}
          data-testid="automation-commands" placeholder='[{"command": "spreadsheet.data.sort", "args": {}}]'
          defaultValue={Array.isArray(action.commands) && action.commands.length ? JSON.stringify(action.commands, null, 1) : ""}
          onChange={(event) => {
            try {
              const read: unknown = JSON.parse(event.target.value || "[]");
              const list = Array.isArray(read) ? read : [read];
              if (list.every((item) => item && typeof item === "object" && typeof (item as { command?: unknown }).command === "string")) onChange({ ...action, commands: list });
            } catch {
              // still being typed: the last list read stays
            }
          }} />
        <p className={styles.note}>{t("mrnoteWorkspace.workspace.auto.commandsHint")}</p>
      </>
    );
  } else if (kind === "show_confirmation") {
    body = (
      <input className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.confirmMessage")} placeholder={t("mrnoteWorkspace.workspace.auto.confirmMessage")}
        maxLength={500} value={String(action.message ?? "")} data-testid="automation-confirm-message"
        onChange={(event) => onChange({ ...action, message: event.target.value })} />
    );
  } else if (kind === "open_page") {
    const target = String(action.target ?? "record");
    body = (
      <div className={styles.row}>
        <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.action.open_page")} value={target} data-testid="automation-open-target"
          onChange={(event) => onChange(event.target.value === "page" ? { type: "open_page", target: "page", page_id: "" }
            : event.target.value === "url" ? { type: "open_page", target: "url", url: "" } : { type: "open_page", target: event.target.value })}>
          {OPEN_TARGETS.map((item) => <option key={item} value={item}>{t(`mrnoteWorkspace.workspace.auto.open.${item}` as never)}</option>)}
        </Select>
        {target === "page" ? (
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.open.page")} value={String(action.page_id ?? "")} data-testid="automation-page"
            onChange={(event) => onChange({ ...action, page_id: event.target.value })}>
            <option value="">{t("mrnoteWorkspace.workspace.auto.open.page")}</option>
            {choices.pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}
          </Select>
        ) : null}
        {target === "url" ? (
          <input className={styles.input} type="url" placeholder="https://" aria-label={t("mrnoteWorkspace.workspace.auto.open.url")} data-testid="automation-open-url"
            value={String(action.url ?? "")} onChange={(event) => onChange({ ...action, url: event.target.value })} />
        ) : null}
      </div>
    );
  } else if (kind === "run_agent") {
    body = (
      <>
        <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.agent")} value={String(action.agent_id ?? "")} data-testid="automation-agent"
          onChange={(event) => onChange({ ...action, agent_id: event.target.value })}>
          <option value="">{t("mrnoteWorkspace.workspace.auto.agent")}</option>
          {choices.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </Select>
        <TextWithInsert value={String(action.message ?? "")} label={t("mrnoteWorkspace.workspace.auto.message")} placeholder={t("mrnoteWorkspace.workspace.auto.message")}
          insertables={insertables} t={t} onChange={(message) => onChange({ ...action, message })} />
        <p className={styles.note}>{t("mrnoteWorkspace.workspace.auto.agentsHint")}</p>
      </>
    );
  } else if (kind === "define_variable") {
    const byFormula = typeof action.formula === "string";
    body = (
      <>
        <input className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.variableName")} placeholder={t("mrnoteWorkspace.workspace.auto.variableName")}
          value={String(action.name ?? "")} data-testid="automation-variable-name" onChange={(event) => onChange({ ...action, name: event.target.value.replace(/[{}.]/g, "") })} />
        <div className={styles.row}>
          <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.value")} value={byFormula ? "formula" : "value"}
            onChange={(event) => {
              const rest = without(action, "formula", "value") as AutomationAction;
              onChange(event.target.value === "formula" ? { ...rest, formula: "" } : { ...rest, value: "" });
            }}>
            <option value="value">{t("mrnoteWorkspace.workspace.auto.value")}</option>
            <option value="formula">{t("mrnoteWorkspace.workspace.auto.formula")}</option>
          </Select>
          {byFormula ? (
            <input className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.formula")} placeholder='UPPER(prop("Name"))' value={String(action.formula ?? "")}
              onChange={(event) => onChange({ ...action, formula: event.target.value })} />
          ) : (
            <TextWithInsert value={String(action.value ?? "")} label={t("mrnoteWorkspace.workspace.auto.value")} insertables={insertables} t={t}
              onChange={(value) => onChange({ ...action, value })} />
          )}
        </div>
      </>
    );
  }
  return <div className={styles.stack}>{body}</div>;
}


/** A fresh action of a kind, in the server's shape. */
export function freshAction(type: string, databaseId: string | null): AutomationAction {
  if (type === "set_property") return { type, values: {} };
  if (type === "add_record" || type === "edit_records") return { type, database_id: databaseId ?? "", values: {} };
  if (type === "notify") return { type, user_ids: [], message: "" };
  if (type === "define_variable") return { type, name: "", value: "" };
  if (type === "run_agent") return { type, agent_id: "", message: "" };
  if (type === "show_confirmation") return { type, message: "" };
  if (type === "ai_fill") return { type, property_id: "" };
  if (type === "send_mail") return { type, to: "", subject: "", body: "" };
  if (type === "slack") return { type, channel: "", text: "" };
  if (type === "open_page") return { type, target: "record" };
  if (type === "run_commands") return { type, commands: [] };
  if (type === "run_macro") return { type, macro: "" };
  if (type === "run_script") return { type, macro: "" };
  return { type };
}

export interface ActionListEditorProps {
  readonly value: readonly AutomationAction[];
  readonly onChange: (actions: AutomationAction[]) => void;
  /** The table or database the actions run on (a button property's, an automation's); null for a document's button. */
  readonly databaseId?: string | null;
  /** The page the button or automation lives on (a document's mrButton). */
  readonly pageId?: string | null;
  /** Its notebook (工作区), when the host knows it; else read from the database or the page. */
  readonly notebookId?: string | null;
  /** The record's properties; read from the database when not given. */
  readonly properties?: readonly DatabaseProperty[];
  /** The kinds offered (default every kind; "edit a property" only with a database). */
  readonly kinds?: readonly ActionKind[];
  /** Extra {{…}} the host offers beside the record's properties, the variables, now and user. */
  readonly insertables?: readonly string[];
  /** The people to notify, when the host has them (else the database's people). */
  readonly people?: readonly Person[];
   
  readonly attention?: Readonly<Record<number, string>>;
}

export default function ActionListEditor({ value, onChange, databaseId = null, pageId = null, notebookId = null, properties, kinds, insertables: extra = [], people: givenPeople, attention }: ActionListEditorProps) {
  const t = useTranslations("console-notebooks");
  const [readNotebook, setNotebook] = useState<string | null>(null);
  const notebook = notebookId ?? readNotebook;
  const [own, setOwn] = useState<{ title: string; properties: readonly DatabaseProperty[]; ai: ReadonlyArray<{ id: string; name: string }> } | null>(null);
  const [databases, setDatabases] = useState<Array<{ id: string; title: string }>>([]);
  const [pages, setPages] = useState<Array<{ id: string; title: string }>>([]);
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([]);
  const [schemas, setSchemas] = useState<Record<string, readonly DatabaseProperty[]>>({});
  const { people: databasePeople } = useDatabasePeople(databaseId);
  const people = givenPeople ?? databasePeople;

  useEffect(() => {
    if (databaseId) {
      void getDatabase(databaseId).then((found) => {
        
        const held = (found as { source_state?: { autofill?: Record<string, unknown> } | null }).source_state?.autofill ?? {};
        const ai = isTableDatabase(found)
          ? found.schema.properties.flatMap((prop) => { const column = autofillColumnId(found, prop.id); return column && column in held ? [{ id: column, name: prop.name }] : []; })
          : found.schema.properties.filter((prop) => prop.type === "ai").map((prop) => ({ id: prop.id, name: prop.name }));
        setOwn({ title: found.title, properties: found.schema.properties, ai });
        if (!notebookId) setNotebook(found.notebook_id);
      }, () => undefined);
    } else if (pageId && !notebookId) {
      void apiGet<{ notebook_id?: string }>(`/api/v1/pages/${encodeURIComponent(pageId)}`).then((page) => setNotebook(page.notebook_id ?? null), () => undefined);
    }
  }, [databaseId, pageId, notebookId]);

  useEffect(() => {
    if (!notebook) return;
    let cancelled = false;
    void listDatabases({ notebook_id: notebook }).then((answer) => {
      if (!cancelled) setDatabases((answer.databases ?? []).filter((item) => item.can_edit !== false).map((item) => ({ id: item.id, title: item.title || t("mrnoteWorkspace.workspace.auto.untitled") })));
    }, () => undefined);
    void apiGet<{ items: Array<{ id: string; title: string; page_type: string }> }>(`/api/v1/notebooks/${encodeURIComponent(notebook)}/pages`).then((answer) => {
      if (!cancelled) setPages((answer.items ?? []).filter((page) => OFFICE_PAGE_TYPES.has(page.page_type)).map((page) => ({ id: page.id, title: page.title || t("mrnoteWorkspace.workspace.auto.untitled") })));
    }, () => undefined);
    void listAgents(notebook).then((found) => {
      if (!cancelled) setAgents(found.filter((agent) => agent.enabled).map((agent) => ({ id: agent.id, name: agent.name })));
    }, () => undefined);
    return () => { cancelled = true; };
  }, [notebook, t]);

  const recordProperties = useMemo(() => properties ?? own?.properties ?? [], [properties, own]);
  const choices = useMemo<Choices>(() => ({
    databases: !databaseId || databases.some((item) => item.id === databaseId) || !own ? databases : [{ id: databaseId, title: own.title }, ...databases],
    agents,
    pages,
    schemaOf: (id) => schemas[id] ?? [],
    aiProperties: own?.ai ?? null,
    wantSchema: (id) => {
      if (!id || id === databaseId || schemas[id]) return;
      void getDatabase(id).then((found) => setSchemas((known) => ({ ...known, [id]: found.schema.properties })), () => undefined);
    },
  }), [databases, agents, pages, schemas, databaseId, own]);
  const insertables = useMemo(() => {
    const variables = value.filter((action) => action.type === "define_variable" && action.name).map((action) => `var.${String(action.name)}`);
    return [...recordProperties.map((prop) => `record.${prop.name}`), ...variables, ...extra, "now", "user"];
  }, [recordProperties, value, extra]);
  const offered = (kinds ?? ACTIONS).filter((kind) => (!ROW_ACTIONS.includes(kind) && !WORKBOOK_ACTIONS.includes(kind)) || Boolean(databaseId));
  const set = (index: number, next: AutomationAction) => onChange(value.map((item, at) => (at === index ? next : item)));

  return (
    <div className={styles.stack} data-testid="automation-actions">
      {value.map((action, index) => (
        <div key={index} className={styles.card} data-testid="automation-action" data-attention={attention?.[index] ? "option_gone" : undefined}>
          <div className={styles.stack}>
            {attention?.[index] ? <span className={styles.error} role="alert">{attention[index]}</span> : null}
            <Select className={styles.input} aria-label={t("mrnoteWorkspace.workspace.auto.then")} value={action.type} data-testid="automation-action-type"
              onChange={(event) => set(index, freshAction(event.target.value, databaseId))}>
              {offered.map((kind) => <option key={kind} value={kind}>{t(`mrnoteWorkspace.workspace.auto.action.${kind}` as never)}</option>)}
            </Select>
            <ActionEditor action={action} properties={recordProperties} people={people} t={t} insertables={insertables} choices={choices} databaseId={databaseId ?? ""}
              onChange={(next) => set(index, next)} />
          </div>
          {value.length > 1 ? (
            <button type="button" className={styles.iconText} aria-label={t("mrnoteWorkspace.workspace.auto.remove")}
              onClick={() => onChange(value.filter((_item, at) => at !== index))}>×</button>
          ) : null}
        </div>
      ))}
      {value.length < MAX_ACTIONS ? (
        <button type="button" className={styles.textButton} data-testid="automation-add-action"
          onClick={() => onChange([...value, freshAction(offered.includes("notify") ? "notify" : offered[0], databaseId)])}>
          + {t("mrnoteWorkspace.workspace.auto.addAction")}
        </button>
      ) : null}
    </div>
  );
}
