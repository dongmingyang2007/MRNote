"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { EmbeddedConversation } from "@/components/console/editor/ai-panel/EmbeddedConversation";
import type { ChatMessage } from "@/components/console/editor/ai-panel/chat-message";
import type { ChatModelOption } from "@/components/console/editor/ChatModelPicker";
import { AgentQuestionFields, composeQuestionAnswer, initialQuestionValues, type AgentQuestionValues } from "@/components/notebook/agent-v2/AgentQuestionFields";
import { officeDialogClassName, officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import type { AgentQuestionField } from "@/lib/agent-activity-sdk";
import { createChatCatalogLoadWindow, loadSelectableChatCatalogWithRetry } from "@/lib/selectable-chat-catalog";

import styles from "./Agents.module.css";

export interface AgentSetupChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Under an assistant turn: what it asks, as choices. */
  questions?: readonly AgentQuestionField[];
  /** Under an assistant turn: anything else it carries (a run's steps, proposals to approve). */
  extra?: ReactNode;
  pending?: boolean;
}

let catalog: Promise<ChatModelOption[]> | null = null;
export function useChatModels(): ChatModelOption[] {
  const [models, setModels] = useState<ChatModelOption[]>([]);
  useEffect(() => {
    let live = true;
    catalog ??= loadSelectableChatCatalogWithRetry(new AbortController().signal, createChatCatalogLoadWindow(), "notebook").catch(() => { catalog = null; return []; });
    void catalog.then((found) => { if (live) setModels(found); });
    return () => { live = false; };
  }, []);
  return models;
}

export function AgentSetupChat({ turns, busy, onSend, onStop, landing, placeholder, header, testId, empty }: {
  turns: readonly AgentSetupChatTurn[];
  busy: boolean;
  onSend(text: string): void;
  /** Stops what is running; without it the send button waits while busy (a run cannot be stopped). */
  onStop?(): void;
  /** The empty conversation's title (the AI chat's own empty state). */
  landing: string;
  placeholder: string;
  header?: ReactNode;
  testId?: string;
  /** Drawn instead of the title while there is no turn. */
  empty?: ReactNode;
  /** @deprecated kept for callers; the model is the agent's setting. */
  model?: string | null;
  onModel?(model: string | null): void;
  compact?: boolean;
}) {
  const t = useTranslations("console-notebooks");
  const [answers, setAnswers] = useState<Record<string, AgentQuestionValues>>({});
  // an answer still being written is the panel's streaming answer; the rest are its turns
  const writing = turns.length > 0 && turns[turns.length - 1].role === "assistant" && turns[turns.length - 1].pending ? turns[turns.length - 1] : null;
  const done = writing ? turns.slice(0, -1) : turns;
  const messages = useMemo<ChatMessage[]>(() => done.map((turn) => ({ role: turn.role, content: turn.text, message_id: undefined })), [done]);
  const lastAssistant = done.length > 0 && done[done.length - 1].role === "assistant" ? done.length - 1 : -1;
  return (
    <div className={styles.chatColumn} data-testid={testId}>
      {header}
      <EmbeddedConversation
        messages={messages}
        streaming={Boolean(writing) || busy}
        streamContent={writing?.text ?? ""}
        streamPhase="working"
        onSend={(text) => { if (!busy) onSend(text); }}
        onStop={onStop}
        placeholder={placeholder}
        locked={busy && !onStop}
        empty={empty ?? (landing ? <h2 className={styles.chatLandingTitle}>{landing}</h2> : null)}
        testId={testId ? `${testId}-conversation` : undefined}
        renderTurnExtra={(_message, index) => {
          const turn = done[index];
          if (!turn || turn.role !== "assistant") return null;
          const questions = index === lastAssistant && turn.questions && turn.questions.length > 0 ? turn.questions : null;
          return (
            <>
              {questions ? (
                <QuestionCard t={t} fields={questions} disabled={busy}
                  values={answers[turn.id] ?? initialQuestionValues(questions)}
                  onChange={(id, value) => setAnswers((held) => ({ ...held, [turn.id]: { ...(held[turn.id] ?? initialQuestionValues(questions)), [id]: value } }))}
                  onSubmit={onSend} />
              ) : null}
              {turn.extra}
            </>
          );
        }}
      />
    </div>
  );
}

const BLANK = "—";

export function QuestionCard({ t, fields, values, disabled, onChange, onSubmit }: {
  t: ReturnType<typeof useTranslations>;
  fields: readonly AgentQuestionField[];
  values: AgentQuestionValues;
  disabled: boolean;
  onChange(id: string, value: string | string[]): void;
  /** The answer, one "label: value" line per shown field. */
  onSubmit(text: string): void;
}) {
  // a choice left at — is an answer here (leave it unset), so the card is sent as it stands
  const ready = composeQuestionAnswer(fields, values, undefined, BLANK).trim() !== "";
  return (
    <form className={`${officeDialogClassName({ pane: true })} ${styles.questionCard}`} data-testid="agent-chat-questions"
      onSubmit={(event) => { event.preventDefault(); if (ready && !disabled) onSubmit(composeQuestionAnswer(fields, values, undefined, BLANK)); }}>
      <AgentQuestionFields fields={fields} values={values} disabled={disabled} onChange={onChange}
        onPress={(id, value) => { if (!disabled) onSubmit(composeQuestionAnswer(fields, values, { fieldId: id, value }, BLANK)); }} />
      <div className={`${od.footer} ${styles.questionFoot}`}>
        <button type="submit" className={od.primaryButton} disabled={disabled || !ready} data-testid="agent-chat-answer">{t("forms.submit")}</button>
      </div>
    </form>
  );
}
