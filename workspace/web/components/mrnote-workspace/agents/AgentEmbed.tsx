"use client";

import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { useTranslations } from "next-intl";

import AIPanelWindow from "@/components/notebook/contents/AIPanelWindow";
import { agentCard, agentConversations, type AgentCard } from "@/lib/mrnote-workspace/agents";
import type { ObjectMount, ObjectMountContext } from "@/lib/workspace-objects/adapters";
import type { ObjectAddress } from "@/lib/workspace-objects/address";

import { AgentIcon } from "./AgentIcon";
import { agentConversationSource } from "./AgentConversation";
import styles from "./AgentEmbed.module.css";

type Shown = { card: AgentCard | null; readable: boolean } | null;

function anchorOf(address: ObjectAddress): { agentId: string; conversationId?: string } | null {
  return address.anchor?.kind === "agent.conversation" ? { agentId: address.anchor.agentId, conversationId: address.anchor.conversationId } : null;
}

export function AgentEmbed({ address, workspaceId, onStatus }: { address: ObjectAddress; workspaceId: string | null; onStatus?: ObjectMountContext["onStatus"] }) {
  const t = useTranslations("console-notebooks");
  const target = anchorOf(address);
  const [shown, setShown] = useState<Shown>(null);
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    if (!target) return;
    const abort = new AbortController();
    void agentCard(target.agentId, abort.signal).then(async (card) => {
      // a shared conversation hung here: only those its sharing lets read it see it
      const readable = !target.conversationId || (card.can_use && (await agentConversations(target.agentId, abort.signal).catch(() => [])).some((row) => row.id === target.conversationId));
      setShown({ card, readable });
      onStatus?.("ok");
    }).catch(() => { if (!abort.signal.aborted) { setShown({ card: null, readable: false }); onStatus?.("forbidden"); } });
    return () => abort.abort();
  }, [target?.agentId, target?.conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = useMemo(() => (target ? agentConversationSource(target.agentId) : null), [target?.agentId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!target || shown === null) return <div className={styles.card} data-testid="agent-embed" aria-busy="true" />;
  const { card, readable } = shown;
  if (!card) {
    return <div className={styles.card} data-testid="agent-embed" data-state="gone"><span className={styles.note}>{t("mrnoteWorkspace.agents.embed.gone")}</span></div>;
  }
  const head = (
    <div className={styles.head}>
      <AgentIcon icon={card.icon} className={styles.icon} />
      <strong className={styles.name}>{card.name}</strong>
    </div>
  );
  if (!card.can_use) {
    return <div className={styles.card} data-testid="agent-embed" data-state="no-use">{head}<span className={styles.note} data-testid="agent-embed-no-use">{t("mrnoteWorkspace.agents.embed.noUse")}</span></div>;
  }
  if (target.conversationId && !readable) {
    return <div className={styles.card} data-testid="agent-embed" data-state="unreadable">{head}<span className={styles.note} data-testid="agent-embed-unreadable">{t("mrnoteWorkspace.agents.embed.unreadable")}</span></div>;
  }
  if (!talking) {
    return (
      <div className={styles.card} data-testid="agent-embed" data-state="card">
        {head}
        <span className={styles.note}>{target.conversationId ? t("mrnoteWorkspace.agents.embed.sharedLead") : t("mrnoteWorkspace.agents.embed.privateLead")}</span>
        <button type="button" className={styles.talk} onClick={() => setTalking(true)} data-testid="agent-embed-talk">
          {target.conversationId ? t("mrnoteWorkspace.agents.embed.openShared") : t("mrnoteWorkspace.agents.embed.talk")}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.live} data-testid="agent-embed" data-state="live">
      {head}
      <div className={styles.window}>
        <AIPanelWindow
          notebookId={card.notebook_id ?? address.notebookId}
          notebookAuthorityResolved
          notebookWorkspaceId={workspaceId}
          conversationSource={source ?? undefined}
          initialConversationId={target.conversationId}
          initialMessage={null}
        />
      </div>
    </div>
  );
}

export function mountAgentEmbed(address: ObjectAddress, element: HTMLElement, context: ObjectMountContext): ObjectMount {
  const root = createRoot(element);
  const tree = <AgentEmbed address={address} workspaceId={context.pageWorkspaceId ?? null} onStatus={context.onStatus} />;
  root.render(context.withPageContext ? context.withPageContext(tree) : tree);
  return { destroy: () => { queueMicrotask(() => root.unmount()); } };
}
