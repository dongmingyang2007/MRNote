"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { RotateCcw } from "lucide-react";

import { AGENTS_CHANGED_EVENT, listDeletedAgents, restoreAgent, type DeletedAgent } from "@/lib/mrnote-workspace/agents";

import { AgentIcon } from "./AgentIcon";

export interface TrashRowClasses {
  list: string; heading?: string; row: string; art: string; text: string; title: string; where: string; button: string;
}

export function DeletedAgents({ notebookId, query, classes }: { notebookId: string; query: string; classes: TrashRowClasses }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const [items, setItems] = useState<DeletedAgent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void listDeletedAgents(notebookId).then((rows) => { if (live) setItems(rows); }).catch(() => undefined);
    return () => { live = false; };
  }, [notebookId]);
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? items.filter((item) => item.name.toLocaleLowerCase().includes(needle)) : items;
  if (shown.length === 0) return null;
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <section aria-label={t("mrnoteWorkspace.agents.recentlyDeleted")} data-testid="trash-agents">
      <div className={classes.heading}>{t("mrnoteWorkspace.agents.recentlyDeleted")}</div>
      <ul className={classes.list}>
        {shown.map((item) => (
          <li key={item.id} className={classes.row} data-testid="trash-agent-row" data-agent-id={item.id}>
            <AgentIcon icon={item.icon} className={classes.art} />
            <span className={classes.text}>
              <span className={classes.title}>{item.name}</span>
              <span className={classes.where}>
                {[when.format(new Date(item.deleted_at)),
                  item.purge_at ? t("mrnoteWorkspace.workspace.trash.purgeIn", { days: String(Math.max(0, Math.ceil((Date.parse(item.purge_at) - Date.now()) / 86_400_000))) }) : null]
                  .filter(Boolean).join(" · ")}
              </span>
            </span>
            <button type="button" className={classes.button} disabled={!item.can_restore || busy === item.id}
              aria-label={t("mrnoteWorkspace.agents.restoreAgent", { name: item.name })} title={t("mrnoteWorkspace.workspace.trash.restore")}
              data-testid="trash-agent-restore"
              onClick={() => {
                setBusy(item.id);
                void restoreAgent(item.id).then(() => {
                  setItems((held) => held.filter((entry) => entry.id !== item.id));
                  window.dispatchEvent(new Event(AGENTS_CHANGED_EVENT));
                }).catch(() => undefined).finally(() => setBusy(null));
              }}>
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
