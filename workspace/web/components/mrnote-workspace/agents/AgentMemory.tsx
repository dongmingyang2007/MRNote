"use client";

import { useEffect, useState } from "react";

import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import { Bot, Trash2, User } from "@/components/office-ribbon/icons/houseIcons";
import { addAgentMemory, agentMemory, deleteAgentMemory, setAgentMemorySummary, updateAgentMemory, type AgentMemoryNote } from "@/lib/mrnote-workspace/agents";

import type { T } from "./agentForm";
import styles from "./AgentSettings.module.css";

export function AgentMemoryDialog({ t, agentId, canEdit, onClose }: { t: T; agentId: string; canEdit: boolean; onClose(): void }) {
  const [notes, setNotes] = useState<AgentMemoryNote[] | null>(null);
  const [draft, setDraft] = useState("");
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void agentMemory(agentId).then((found) => { setNotes(found.notes); setSummary(found.summary ?? ""); }).catch(() => { setNotes([]); setSummary(""); });
  }, [agentId]);
  const fail = () => setError(t("mrnoteWorkspace.agents.saveFailed"));
  return (
    <OfficeDialogShell open title={t("mrnoteWorkspace.agents.memoryTitle")} description={t("mrnoteWorkspace.agents.memoryLead")}
      defaultActionLabel={t("mrnoteWorkspace.agents.external.done")} cancelActionLabel={t("mrnoteWorkspace.agents.close")} showCancelAction={false}
      onDefaultAction={onClose} onCancel={onClose} testIdPrefix="agent-memory">
      {summary !== null ? (
        <label className={styles.memorySummary}>
          <span className={od.hint}>{t("mrnoteWorkspace.agents.memorySummary")}</span>
          <textarea rows={3} defaultValue={summary} disabled={!canEdit} maxLength={2000} placeholder={t("mrnoteWorkspace.agents.memorySummaryEmpty")}
            aria-label={t("mrnoteWorkspace.agents.memorySummary")} data-testid="agent-memory-summary"
            onBlur={(event) => {
              const text = event.target.value.trim();
              if (text !== summary) void setAgentMemorySummary(agentId, text).then((next) => setSummary(next.summary)).catch(fail);
            }} />
        </label>
      ) : null}
      <div className={styles.memoryList} data-testid="agent-memory-list">
        {notes === null ? <p className={od.hint}>…</p> : notes.length === 0 ? <p className={od.hint}>{t("mrnoteWorkspace.agents.memoryEmpty")}</p> : notes.map((note) => (
          <div key={note.id} className={styles.memoryNote} data-testid="agent-memory-note">
            <span className={styles.rowIcon} aria-hidden title={note.run_id ? t("mrnoteWorkspace.agents.memoryByAgent") : t("mrnoteWorkspace.agents.memoryByPerson")}>
              {note.run_id ? <Bot size={13} /> : <User size={13} />}
            </span>
            <textarea rows={2} defaultValue={note.text} disabled={!canEdit} maxLength={500} aria-label={t("mrnoteWorkspace.agents.memory")}
              onBlur={(event) => {
                const text = event.target.value.trim();
                if (text && text !== note.text) void updateAgentMemory(agentId, note.id, text).then((next) => setNotes((held) => (held ?? []).map((item) => (item.id === note.id ? next : item)))).catch(fail);
              }} />
            {canEdit ? (
              <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} title={t("mrnoteWorkspace.agents.remove")}
                onClick={() => void deleteAgentMemory(agentId, note.id).then(() => setNotes((held) => (held ?? []).filter((item) => item.id !== note.id))).catch(fail)}>
                <Trash2 size={13} aria-hidden />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {canEdit ? (
        <div className={od.row}>
          <input type="text" className={styles.memoryAdd} value={draft} maxLength={500} placeholder={t("mrnoteWorkspace.agents.memoryAdd")} data-testid="agent-memory-add"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !draft.trim()) return;
              event.preventDefault();
              void addAgentMemory(agentId, draft.trim()).then((note) => { setNotes((held) => [...(held ?? []), note]); setDraft(""); }).catch(fail);
            }} />
        </div>
      ) : null}
      {error ? <p className={od.error} role="alert">{error}</p> : null}
    </OfficeDialogShell>
  );
}
