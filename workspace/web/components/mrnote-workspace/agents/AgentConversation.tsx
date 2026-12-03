"use client";

import { useMemo } from "react";

import AIPanelWindow from "@/components/notebook/contents/AIPanelWindow";
import type { AIConversationSource } from "@/components/console/editor/ai-panel/chat-message";
import { agentChatHome, agentConversations, shareAgentConversation, startAgentConversation, type Agent } from "@/lib/mrnote-workspace/agents";

import type { T } from "./agentForm";
import styles from "./Agents.module.css";

export interface AgentNotebookAuthority {
  resolved: boolean;
  error?: boolean;
  workspaceId: string | null;
  onRetry?: () => void;
}

export function agentConversationSource(agentId: string): AIConversationSource {
  return {
    key: `agent:${agentId}`,
    list: (signal) => agentConversations(agentId, signal).then((rows) => rows.map((row) => ({
      id: row.id, title: row.title, notebook_id: row.notebook_id, updated_at: row.updated_at ?? undefined, shared: Boolean(row.shared), mine: row.mine !== false,
    }))),
    // AGENT-UNIFY S4: private to its starter, or shared with everyone who may use the agent
    share: (conversationId, shared) => shareAgentConversation(agentId, conversationId, shared).then(() => undefined),
    create: (signal) => startAgentConversation(agentId, signal).then((row) => ({ id: row.id, title: row.title, notebook_id: row.notebook_id, updated_at: row.updated_at ?? undefined })),
  };
}

export function AgentConversation({ agent, notebookId, authority, first = null, conversationId, composerOnly = false, onResolved, placeholder }: {
  t?: T;
  agent: Agent;
  notebookId: string;
  authority: AgentNotebookAuthority;
  /** Sent once as the first message (a host handing words over). */
  first?: { id: string; text: string } | null;
  /** One of its conversations to open (from the agent's home); absent, the newest. */
  conversationId?: string;
  /** The Home's box: a blank draft drawn as its composer alone; its first send makes the conversation. */
  composerOnly?: boolean;

  placeholder?: string;
  /** The conversation it shows, once there is one (the box's first send, or the one opened). */
  onResolved?(conversationId: string): void;
}) {
  const source = useMemo(() => agentConversationSource(agent.id), [agent.id]);

  const home = agentChatHome(agent, { notebookId, workspaceId: authority.workspaceId });
  return (
    <div className={styles.agentConversation} data-testid={composerOnly ? "agent-home-chat" : "agent-conversation"}>
      <AIPanelWindow
        notebookId={home.notebookId}
        notebookAuthorityResolved={home.own || authority.resolved}
        notebookAuthorityError={home.own ? false : authority.error}
        notebookWorkspaceId={home.workspaceId}
        onRetryNotebookAuthority={authority.onRetry}
        conversationSource={source}
        initialConversationId={conversationId}
        initialMessage={first}
        composerOnly={composerOnly}
        composerPlaceholder={placeholder}
        onConversationResolved={onResolved}
      />
    </div>
  );
}
