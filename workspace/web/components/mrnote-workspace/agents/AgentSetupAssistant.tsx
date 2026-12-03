"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Sparkles, X, WandSparkles } from "@/components/office-ribbon/icons/houseIcons";
import { DEFAULT_AGENT_OPTIONS, draftTurn, type AgentDraft, type DraftMessage } from "@/lib/mrnote-workspace/agents";

import { AgentSetupChat, type AgentSetupChatTurn } from "./AgentSetupChat";
import { sectionsChanged, type AgentForm, type T } from "./agentForm";
import styles from "./AgentSettings.module.css";

export function AgentSetupAssistant({ t, form, onApply, firstMessage, onClose, onUnresolved, notebookId, state = "open" }: {
  t: T;
  form: AgentForm;
  /** The notebook the agent lives in: what "this notebook" means to the drafting turn (a whole-notebook grant). */
  notebookId?: string | null;
  /** The draft laid onto the page, and the cards it changed. */
  onApply(next: AgentForm, changed: Set<string>): void;
  /** Sent once when the assistant opens (the new-agent screen's request, a template's). */
  firstMessage?: string | null;
  onClose?(): void;
  onUnresolved?(names: string[]): void;
  state?: "open" | "closed";
}) {
  const [turns, setTurns] = useState<AgentSetupChatTurn[]>([]);
  const [messages, setMessages] = useState<DraftMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(form);
  const unresolved = useRef<string[]>([]);
  const history = useRef<DraftMessage[]>([]);
  useLayoutEffect(() => { latest.current = form; history.current = messages; });
  // the first message's request is ended with the dock; a dock that comes back (reopened, or React's dev

  const sent = useRef(false);
  const firstPending = useRef(false);
  useEffect(() => () => {
    if (abort.current && firstPending.current) sent.current = false;
    abort.current?.abort();
  }, []);

  const send = async (text: string) => {
    const asked: DraftMessage[] = [...history.current, { role: "user", content: text }];
    const pendingId = `a-${asked.length}-${Date.now()}`;
    setMessages(asked);
    setTurns((held) => [...held, { id: `u-${pendingId}`, role: "user", text }, { id: pendingId, role: "assistant", text: "", pending: true }]);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const base = latest.current;
      const answer = await draftTurn(asked, { ...base, unresolved_access: unresolved.current, ...(notebookId ? { notebook_id: notebookId } : {}) } as Partial<AgentDraft>, controller.signal);
      const now = latest.current;
      // no answer from the model (#48): its words are said, the settings stay as they are
      const callable = answer.draft.callable_agents;
      const next: AgentForm = answer.error ? now : {
        ...now, name: answer.draft.name || now.name, icon: answer.draft.icon || now.icon, description: answer.draft.description, instructions: answer.draft.instructions,
        triggers: answer.draft.triggers, access: answer.draft.access, web_access: answer.draft.web_access,
        // #27 memory the instructions rely on; #46/#47 the agents it may call, by the assistant
        memory_enabled: answer.draft.memory_enabled ?? now.memory_enabled,
        ...(callable ? { options: { ...DEFAULT_AGENT_OPTIONS, ...(now.options ?? {}), callable_agents: callable.map((item) => item.id) } } : {}),
      };
      unresolved.current = answer.draft.unresolved_access ?? [];
      onUnresolved?.(unresolved.current);
      onApply(next, sectionsChanged(now, next));
      setMessages((held) => [...held, { role: "assistant", content: answer.reply }]);
      setTurns((held) => held.map((turn) => (turn.id === pendingId ? {
        ...turn, text: answer.reply || t("mrnoteWorkspace.agents.assistant.updated"), pending: false,
        // every field the server says (a default, bounds, a placeholder, `when`: 「其他」's text field only with 「其他」)
        questions: answer.questions.map((q) => ({ ...q })),
      } : turn)));
    } catch {
      setMessages((held) => held.slice(0, -1));
      if (controller.signal.aborted) setTurns((held) => held.filter((turn) => turn.id !== pendingId && turn.id !== `u-${pendingId}`));
      else setTurns((held) => held.map((turn) => (turn.id === pendingId ? { ...turn, text: t("mrnoteWorkspace.agents.draftFailed"), pending: false } : turn)));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  useEffect(() => {
    if (firstMessage && !sent.current) {
      sent.current = true;
      firstPending.current = true;
      void send(firstMessage).finally(() => { firstPending.current = false; });
    }
    // the first message is sent once, when the dock opens with it
  }, [firstMessage]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = form.name.trim() || t("mrnoteWorkspace.agents.untitled");
  return (
    <aside className={styles.dock} data-state={state} data-testid="agent-setup-assistant" aria-label={t("mrnoteWorkspace.agents.assistant.title")}>
      {/* the AI panel's own header (DockedTitlebar's classes) */}
      <div className="ai-panel-header" data-testid="agent-assistant-head">
        <div className="ai-panel-header-left">
          <WandSparkles size={14} aria-hidden />
          <span>{t("mrnoteWorkspace.agents.assistant.title")}</span>
        </div>
        {onClose ? (
          <div className="ai-panel-header-actions">
            <button type="button" className="ai-panel-icon-btn" aria-label={t("mrnoteWorkspace.agents.assistant.hide")} title={t("mrnoteWorkspace.agents.assistant.hide")} onClick={onClose} data-testid="agent-assistant-close">
              <X size={14} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      <div className={styles.dockBody}>
        <AgentSetupChat
          testId="agent-draft-chat"
          compact
          turns={turns}
          busy={busy}
          onSend={(text) => void send(text)}
          onStop={() => abort.current?.abort()}
          landing=""
          placeholder={t("mrnoteWorkspace.agents.assistant.placeholder")}
          model={null}
          empty={(
            <div className={styles.welcome}>
              <span className={styles.welcomeMark} aria-hidden><Sparkles size={18} /></span>
              <h3 className={styles.welcomeTitle}>{t("mrnoteWorkspace.agents.assistant.welcome", { name })}</h3>
              {/* */}
              <p className={styles.welcomeLead}>{t("mrnoteWorkspace.agents.assistant.lead")}</p>
            </div>
          )}
        />
      </div>
    </aside>
  );
}
