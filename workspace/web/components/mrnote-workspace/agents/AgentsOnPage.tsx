"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { agentsOnPage, takeAgentOffPage, type PageAgent } from "@/lib/mrnote-workspace/agents";

import { AgentIcon } from "./AgentIcon";
import styles from "./AgentsOnPage.module.css";

export function AgentsOnPage({ pageId, open }: { pageId: string; open: boolean }) {
  const t = useTranslations("console-notebooks");
  const [agents, setAgents] = useState<PageAgent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback((signal?: { live: boolean }) => {
    void agentsOnPage(pageId).then((rows) => { if (!signal || signal.live) setAgents(rows); }).catch(() => undefined);
  }, [pageId]);
  useEffect(() => {
    if (!open) return;
    const signal = { live: true };
    load(signal);
    return () => { signal.live = false; };
  }, [open, load]);
  if (agents.length === 0) return null;
  return (
    <section className={styles.group} aria-label={t("mrnoteWorkspace.agents.onPage.title")} data-testid="page-agents">
      <h3 className={styles.heading}>{t("mrnoteWorkspace.agents.onPage.title")}</h3>
      {agents.map((agent) => (
        <div key={agent.id} className={styles.row} data-testid="page-agent">
          <AgentIcon icon={agent.icon} className={styles.icon} />
          <span className={styles.copy}>
            <strong>{agent.name}</strong>
            <small>{t(`mrnoteWorkspace.agents.level.${agent.level}`)}{agent.inherited ? ` · ${t("mrnoteWorkspace.agents.onPage.inherited")}` : ""}</small>
          </span>
          {agent.removable ? (
            <button type="button" className={styles.remove} disabled={busy === agent.id} data-testid="page-agent-remove"
              onClick={() => { setBusy(agent.id); void takeAgentOffPage(pageId, agent.id).then(setAgents).catch(() => undefined).finally(() => setBusy(null)); }}>
              {t("mrnoteWorkspace.agents.onPage.remove")}
            </button>
          ) : null}
        </div>
      ))}
    </section>
  );
}
