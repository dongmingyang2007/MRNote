"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { GlassButton } from "@/components/console/glass/GlassButton";
import { EmbeddedConversation } from "@/components/console/editor/ai-panel/EmbeddedConversation";
import type { ChatMessage } from "@/components/console/editor/ai-panel/chat-message";
import { formatStreamError, streamPhaseFrom, type StreamPhase } from "@/components/console/editor/ai-panel/stream-helpers";
import { normalizeChatSources, type ChatSource } from "@/components/console/chat/AITurnSources";
import { askQuickAnswer } from "@/lib/mrnote-workspace/quick-answer";
import { registerQuickAnswer } from "@/lib/mrnote-workspace/workspace/quick-answer-slot";

import styles from "./QuickAnswer.module.css";

export interface QuickAnswerProps {
  query: string;
  notebookId?: string;
  workspaceId?: string;
  onContinue(conversationId: string): void;
}

interface AnswerState {
  conversationId: string | null;
  content: string;
  reasoning: string;
  phase: StreamPhase | null;
  sources: ChatSource[] | undefined;
  done: boolean;
  error: string | null;
}

const START: AnswerState = { conversationId: null, content: "", reasoning: "", phase: null, sources: undefined, done: false, error: null };

export function QuickAnswer({ query, notebookId, workspaceId, onContinue }: QuickAnswerProps) {
  const t = useTranslations("console-notebooks");
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  const asked = query.trim();
  const [state, setState] = useState<AnswerState>(START);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!asked) return undefined;
    const controller = new AbortController();
    abortRef.current = controller;
    setState(START);
    void (async () => {
      let content = "";
      let reasoning = "";
      try {
        for await (const item of askQuickAnswer({ query: asked, notebookId, workspaceId, signal: controller.signal })) {
          if (controller.signal.aborted) return;
          if (item.kind === "conversation") {
            setState((s) => ({ ...s, conversationId: item.id }));
            continue;
          }
          const { event, data } = item;
          if (event === "status") {
            setState((s) => ({ ...s, phase: streamPhaseFrom(data.phase) }));
          } else if (event === "sources") {
            const sources = normalizeChatSources(data.sources);
            setState((s) => ({ ...s, sources }));
          } else if (event === "reasoning") {
            reasoning = typeof data.snapshot === "string" ? data.snapshot : reasoning + (typeof data.content === "string" ? data.content : "");
            setState((s) => ({ ...s, reasoning }));
          } else if (event === "token") {
            content = typeof data.snapshot === "string" ? data.snapshot : content + (typeof data.content === "string" ? data.content : "");
            setState((s) => ({ ...s, content, phase: null }));
          } else if (event === "message_done") {
            content = (typeof data.content === "string" && data.content) || content;
            const sources = Object.prototype.hasOwnProperty.call(data, "sources") ? normalizeChatSources(data.sources) : undefined;
            setState((s) => ({ ...s, content, sources: sources ?? s.sources, phase: null, done: true }));
          } else if (event === "error") {
            const message = typeof data.technical_details === "string" && data.technical_details.trim() ? data.technical_details : data.message;
            setState((s) => ({ ...s, error: formatStreamError(tRef.current, message), phase: null, done: true }));
          }
        }
        if (!controller.signal.aborted) setState((s) => (s.done ? s : { ...s, done: true }));
      } catch (error) {
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, error: formatStreamError(tRef.current, error instanceof Error ? error.message : undefined), done: true }));
      }
    })();
    return () => {
      controller.abort();
      if (abortRef.current === controller) abortRef.current = null;
    };
  }, [asked, notebookId, workspaceId]);

  const messages = useMemo<ChatMessage[]>(() => {
    if (!asked) return [];
    const turns: ChatMessage[] = [{ role: "user", content: asked }];
    if (state.error) turns.push({ role: "assistant", content: state.error, is_error: true });
    else if (state.done) turns.push({ role: "assistant", content: state.content, sources: state.sources });
    return turns;
  }, [asked, state.content, state.done, state.error, state.sources]);

  if (!asked) return null;
  return (
    <section className={styles.quickAnswer} aria-label={t("mrnoteWorkspace.agents.quickAnswer")} aria-busy={!state.done} data-testid="quick-answer">
      <EmbeddedConversation
        messages={messages}
        streaming={!state.done}
        streamContent={state.content}
        streamPhase={state.phase}
        streamReasoning={state.reasoning}
        onSend={NO_SEND}
        onStop={() => abortRef.current?.abort()}
        composer={false}
        className={styles.transcript}
        testId="quick-answer-transcript"
      />
      <div className={styles.foot}>
        <GlassButton
          type="button"
          size="compact"
          disabled={!state.conversationId}
          onClick={() => { if (state.conversationId) onContinue(state.conversationId); }}
          data-testid="quick-answer-continue"
        >
          {t("mrnoteWorkspace.agents.quickAnswerContinue")}
        </GlassButton>
      </div>
    </section>
  );
}

const NO_SEND = () => undefined;

registerQuickAnswer(QuickAnswer);

export default QuickAnswer;
