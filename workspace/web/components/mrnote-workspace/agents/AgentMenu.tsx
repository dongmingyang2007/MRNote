"use client";

import ConfirmDialog from "@/components/ui/ConfirmDialog";
import type { PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import type { Agent } from "@/lib/mrnote-workspace/agents";

import type { T } from "./agentForm";

export interface AgentMenuActions {
  onNewChat(): void;
  onRunNow(): void;
  onDuplicate(): void;
  onSetEnabled(enabled: boolean): void;
  onDelete(): void;
}

export const mayDeleteAgent = (agent: Pick<Agent, "your_level">): boolean => agent.your_level === "owner" || agent.your_level === "full";

export function agentMenuEntries(t: T, agent: Pick<Agent, "enabled" | "your_level">, actions: AgentMenuActions): PointerContextMenuEntry[] {
  const canEdit = agent.your_level === "owner" || agent.your_level === "full" || agent.your_level === "edit";
  return [
    { id: "chat", label: t("mrnoteWorkspace.agents.newChatWith"), onSelect: actions.onNewChat, testId: "agent-menu-new-chat" },
    { id: "run", label: t("mrnoteWorkspace.agents.runNow"), onSelect: actions.onRunNow, testId: "agent-menu-run" },
    { id: "sep1", separator: true },
    ...(canEdit ? [
      { id: "duplicate", label: t("mrnoteWorkspace.agents.duplicate"), testId: "agent-menu-duplicate", onSelect: actions.onDuplicate },
      agent.enabled
        ? { id: "pause", label: t("mrnoteWorkspace.agents.pause"), onSelect: () => actions.onSetEnabled(false), testId: "agent-menu-pause" }
        : { id: "resume", label: t("mrnoteWorkspace.agents.resume"), onSelect: () => actions.onSetEnabled(true), testId: "agent-menu-resume" },
    ] : []),
    ...(mayDeleteAgent(agent) ? [
      { id: "sep2", separator: true as const },
      { id: "delete", label: t("mrnoteWorkspace.agents.delete"), danger: true, onSelect: actions.onDelete, testId: "agent-menu-delete" },
    ] : []),
  ];
}

/** The one confirmation before an agent goes to "Recently deleted" (restorable for 30 days). */
export function AgentDeleteDialog({ t, name, open, onCancel, onConfirm }: { t: T; name: string; open: boolean; onCancel(): void; onConfirm(): void }) {
  return (
    <ConfirmDialog
      open={open}
      title={t("mrnoteWorkspace.agents.deleteTitle", { name })}
      body={t("mrnoteWorkspace.agents.deleteRestorable")}
      confirmLabel={t("mrnoteWorkspace.agents.delete")}
      confirmVariant="destructive"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
