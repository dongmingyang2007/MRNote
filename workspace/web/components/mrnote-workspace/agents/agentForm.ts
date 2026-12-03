"use client";

import { useTranslations } from "next-intl";

import {
  DEFAULT_AGENT_OPTIONS, draftAsInput,
  type Agent, type AgentGrant, type AgentInput, type AgentOptions, type AgentTrigger,
} from "@/lib/mrnote-workspace/agents";

export type T = (key: string, values?: Record<string, string | number>) => string;

export function useT(): T {
  const t = useTranslations("console-notebooks");
  return (key, values) => t(key as never, values as never);
}

export interface AgentForm {
  name: string;
  icon: string;
  description: string;
  instructions: string;
  triggers: AgentTrigger[];
  access: AgentGrant[];
  web_access: boolean;
  model: string | null;
  approval_mode?: "auto" | "external" | "ask";
  enabled?: boolean;
  memory_enabled?: boolean;
  options?: AgentOptions;
}

export const EMPTY_FORM: AgentForm = {
  name: "", icon: "", description: "", instructions: "", triggers: [], access: [], web_access: false, model: null,
  approval_mode: "external", enabled: true, memory_enabled: false,
  options: { ...DEFAULT_AGENT_OPTIONS, callable_agents: [] },
};

export function formOf(agent: Agent): AgentForm {
  return {
    name: agent.name, icon: agent.icon, description: agent.description, instructions: agent.instructions, triggers: agent.triggers,
    access: agent.access, web_access: agent.web_access, model: agent.model, approval_mode: agent.approval_mode,
    enabled: agent.enabled, memory_enabled: agent.memory_enabled,
    options: { ...DEFAULT_AGENT_OPTIONS, ...(agent.options ?? {}) },
  };
}

/** Everything the server keeps of a form (Create and Save send the same). */
export function formAsInput(form: AgentForm, fallbackName: string, notebookId?: string): AgentInput {
  const input = draftAsInput({ ...form, name: form.name.trim() || fallbackName }, notebookId);
  return {
    ...input,
    approval_mode: form.approval_mode ?? "external",
    memory_enabled: Boolean(form.memory_enabled),
    ...(form.enabled === undefined ? {} : { enabled: form.enabled }),
    ...(form.options ? { options: form.options } : {}),
  };
}

/** The settings sections a change touched (they glow once): the assistant's edits are shown where they land. */
export function sectionsChanged(before: AgentForm, after: AgentForm): Set<string> {
  const changed = new Set<string>();
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(before.name, after.name) || !same(before.icon, after.icon) || !same(before.description, after.description)) changed.add("identity");
  if (!same(before.triggers, after.triggers)) changed.add("triggers");
  if (!same(before.instructions, after.instructions)) changed.add("instructions");
  if (!same(before.access, after.access) || before.web_access !== after.web_access) changed.add("access");
  if (!same(before.options, after.options) || before.memory_enabled !== after.memory_enabled || before.approval_mode !== after.approval_mode) changed.add("advanced");
  return changed;
}

export function failureText(failure: unknown, fallback: string): string {
  const message = (failure as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.trim() ? message.slice(0, 300) : fallback;
}

export const ALL_TEMPLATES = [
  "qa", "assign", "status", "feedback", "kb", "brief", "meeting",
  "standup", "comments", "overdue", "dashboard", "translate", "review", "quality", "followup",
] as const;
export type TemplateId = (typeof ALL_TEMPLATES)[number];

/** Each template's picture (one the server keeps: AGENT_ICONS in services/mrnote_workspace_ai/agents.py). */
export const TEMPLATE_ICONS: Record<TemplateId, string> = {
  qa: "art:qa", assign: "art:assign", status: "art:status", feedback: "art:feedback", kb: "art:kb", brief: "art:schedule", meeting: "art:meeting",
  standup: "art:schedule", comments: "art:comment", overdue: "art:send", dashboard: "art:database", translate: "art:editor", review: "art:shield",
  quality: "art:database", followup: "art:people",
};

type TriggerPreset = Omit<AgentTrigger, "tz">;
/**
 * What a template sets before the assistant drafts the rest from its request -- the least it needs and nothing
 * more: its triggers when they name nothing of the workspace (a schedule, a comment, an @mention, meeting notes
 * finished; a database trigger needs the database, which the assistant asks for), no pages or databases granted,
 * the web off (research says it needs it; the person turns it on), approval of what leaves MR Office kept.
 */
export const TEMPLATE_TRIGGERS: Record<TemplateId, TriggerPreset[]> = {
  qa: [{ type: "mention" }],
  assign: [],
  status: [{ type: "schedule", every: "week", weekday: 4, at: "17:00" }],
  feedback: [],
  kb: [{ type: "schedule", every: "week", weekday: 0, at: "09:00" }],
  // 30 minutes before an event of the calendar of whoever turns it on (AGENT-UNIFY S3)
  brief: [{ type: "calendar_event_starting", minutes_before: 30 }],
  meeting: [{ type: "meeting_notes_finished" }],
  standup: [{ type: "schedule", every: "weekday", at: "09:00" }],
  comments: [{ type: "comment" }],
  overdue: [{ type: "schedule", every: "day", at: "09:00" }],
  // a window the AI makes and keeps up to date, through the AI window's own checks
  dashboard: [{ type: "schedule", every: "week", weekday: 0, at: "09:00" }],
  // by themselves (the folder / the document is the person's to choose: incompleteTriggers), @ as the second way
  translate: [{ type: "page_in_folder" }, { type: "mention" }],
  review: [{ type: "page_updated", debounce_seconds: 600 }, { type: "mention" }],
  quality: [{ type: "schedule", every: "weekday", at: "08:00" }],
  followup: [{ type: "schedule", every: "weekday", at: "10:00" }],
};

export function incompleteTriggers(triggers: readonly AgentTrigger[]): ("page" | "folder")[] {
  const missing = new Set<"page" | "folder">();
  for (const trigger of triggers) {
    if (trigger.type === "page_updated" && !trigger.page_id && !trigger.database_id) missing.add("page");
    if (trigger.type === "page_in_folder" && !trigger.folder_id) missing.add("folder");
  }
  return [...missing];
}

export function isTemplateId(id: string): id is TemplateId {
  return (ALL_TEMPLATES as readonly string[]).includes(id);
}

/** A template's form, before the assistant drafts from its request. */
export function templateForm(id: TemplateId, t: T, zone = localZone()): AgentForm {
  return {
    ...EMPTY_FORM,
    icon: TEMPLATE_ICONS[id],
    name: t(`mrnoteWorkspace.agents.template.${id}.name`),
    description: t(`mrnoteWorkspace.agents.template.${id}.description`),
    triggers: TEMPLATE_TRIGGERS[id].map((trigger) => (trigger.type === "schedule" ? { ...trigger, tz: zone } : { ...trigger })),
    access: [],
    web_access: false,
    approval_mode: "external",
  };
}

function localZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
