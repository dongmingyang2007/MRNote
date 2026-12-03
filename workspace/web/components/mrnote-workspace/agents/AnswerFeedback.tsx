"use client";

import { useEffect, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";

import { conversationFeedback, setMessageFeedback, type MessageFeedback } from "@/lib/mrnote-workspace/agents";

import styles from "./AnswerFeedback.module.css";

const read = new Map<string, Promise<Record<string, MessageFeedback>>>();

/** Forget what was read (a test, a sign-out). */
export function resetAnswerFeedbackCache(): void {
  read.clear();
}

function heldFor(conversationId: string): Promise<Record<string, MessageFeedback>> {
  let held = read.get(conversationId);
  if (!held) {
    held = conversationFeedback(conversationId).catch(() => ({}));
    read.set(conversationId, held);
  }
  return held;
}

export function AnswerFeedback({ conversationId, messageId }: { conversationId: string; messageId: string }) {
  const t = useTranslations("console-notebooks");
  const [mine, setMine] = useState<MessageFeedback | null>(null);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void heldFor(conversationId).then((all) => { if (live) setMine(all[messageId] ?? null); });
    return () => { live = false; };
  }, [conversationId, messageId]);
  const save = (rating: MessageFeedback["rating"] | null, words?: string) => {
    setBusy(true);
    void setMessageFeedback(messageId, rating, words).then((next) => {
      setMine(next);
      void heldFor(conversationId).then((all) => { if (next) all[messageId] = next; else delete all[messageId]; });
    }).catch(() => undefined).finally(() => setBusy(false));
  };
  const press = (rating: MessageFeedback["rating"]) => {
    if (mine?.rating === rating) { setNoting(false); save(null); return; }
    save(rating);
    setNoting(rating === "not_helpful");
    setNote("");
  };
  return (
    <span className={styles.feedback} data-testid={`answer-feedback-${messageId}`}>
      <button type="button" className={`dash-chat-user-action${mine?.rating === "helpful" ? " is-active" : ""}`} disabled={busy}
        aria-pressed={mine?.rating === "helpful"} aria-label={t("mrnoteWorkspace.agents.feedback.helpful")} title={t("mrnoteWorkspace.agents.feedback.helpful")}
        data-testid="answer-feedback-helpful" onClick={() => press("helpful")}>
        <ThumbsUp size={14} aria-hidden />
      </button>
      <button type="button" className={`dash-chat-user-action${mine?.rating === "not_helpful" ? " is-active" : ""}`} disabled={busy}
        aria-pressed={mine?.rating === "not_helpful"} aria-label={t("mrnoteWorkspace.agents.feedback.notHelpful")} title={t("mrnoteWorkspace.agents.feedback.notHelpful")}
        data-testid="answer-feedback-not-helpful" onClick={() => press("not_helpful")}>
        <ThumbsDown size={14} aria-hidden />
      </button>
      {noting ? (
        <form className={styles.note} onSubmit={(event) => { event.preventDefault(); save("not_helpful", note.trim() || undefined); setNoting(false); }}>
          <input type="text" value={note} maxLength={1000} autoFocus placeholder={t("mrnoteWorkspace.agents.feedback.notePlaceholder")}
            aria-label={t("mrnoteWorkspace.agents.feedback.notePlaceholder")} data-testid="answer-feedback-note"
            onChange={(event) => setNote(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setNoting(false); }} />
          <button type="submit" className={styles.send} disabled={busy || !note.trim()} data-testid="answer-feedback-send">{t("mrnoteWorkspace.agents.feedback.send")}</button>
        </form>
      ) : null}
    </span>
  );
}
