"use client";

import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useTranslations } from "next-intl";

import { useWindowManagerActions } from "@/components/notebook/WindowManager";
import { ChevronDown, ChevronRight, MoreHorizontal, Plus } from "@/components/office-ribbon/icons/houseIcons";
import { PointerContextMenu } from "@/components/ui/PointerContextMenu";
import { toast } from "@/hooks/use-toast";
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";
import { OPEN_NEW_AGENT_EVENT, takePendingAgentRequest, type OpenNewAgentDetail } from "@/lib/mrnote-workspace/agent-offer";
import { AGENTS_CHANGED_EVENT, deleteAgent, duplicateAgent, listAgents, runAgent, triggerSummary, updateAgent, type Agent } from "@/lib/mrnote-workspace/agents";

import { SidebarGlyph } from "../workspace/SidebarGlyph";
import { SidebarRow, sidebarRowStyles as rowStyles } from "../workspace/SidebarRow";
import sectionStyles from "../workspace/WorkspaceSidebar.module.css";
import styles from "./Agents.module.css";
import { AgentIcon } from "./AgentIcon";
import { AgentDeleteDialog, agentMenuEntries } from "./AgentMenu";

const CLOSED_KEY = "mrai.mrnote-workspace.sidebar.agents-closed";

/** What a row says at its end: paused, shared with me, or when it runs. */
function rowNote(agent: Agent, t: (key: string, values?: Record<string, string | number>) => string): { text: string; tone?: "warn" } | null {
  if (!agent.enabled) return { text: t("mrnoteWorkspace.agents.paused"), tone: "warn" };
  if (agent.your_level !== "owner") return { text: t("mrnoteWorkspace.agents.thread.shared") };
  const first = agent.triggers[0];
  if (!first) return null;
  if (first.type === "schedule") return { text: triggerSummary(first, t, new Map()) };
  return { text: t(`mrnoteWorkspace.agents.runTrigger.${first.type}`) };
}

/** Each notebook's agents as last read: this page's life, and this tab's session (a reload draws the rows at once). */
const heldLists = new Map<string, Agent[]>();
const LIST_KEY = "mrai.mrnote-workspace.agents-list:";

function heldList(notebookId: string): Agent[] | null {
  const held = heldLists.get(notebookId);
  if (held) return held;
  try {
    const stored = window.sessionStorage.getItem(LIST_KEY + notebookId);
    const rows = stored ? (JSON.parse(stored) as Agent[]) : null;
    if (Array.isArray(rows)) {
      heldLists.set(notebookId, rows);
      return rows;
    }
  } catch {
    // not kept: read as on a first visit
  }
  return null;
}

function keepList(notebookId: string, rows: Agent[]): void {
  heldLists.set(notebookId, rows);
  try {
    window.sessionStorage.setItem(LIST_KEY + notebookId, JSON.stringify(rows));
  } catch {
    // kept for this page only
  }
}

export function openNewAgent(openWindow: ReturnType<typeof useWindowManagerActions>["openWindow"], notebookId: string, title: string, request?: string): void {

  openWindow({ type: "agent", title, meta: { notebookId, ...(request ? { request } : {}) }, ...(request ? { force_new: true } : {}) });
}

export default function AgentsSidebarSection({ notebookId }: { readonly notebookId: string }) {
  const t = useTranslations("console-notebooks");
  const tt = (key: string, values?: Record<string, string | number>) => t(key as never, values as never);
  const { openWindow } = useWindowManagerActions();

  // while it was read again); a first read shows two placeholder rows, never an empty section
  const [agents, setAgents] = useState<Agent[] | null>(() => heldList(notebookId));
  const [closed, setClosed] = useState(false);
  const load = useCallback(() => {
    let tries = 0;
    const read = () => {
      void listAgents(notebookId)
        .then((rows) => { keepList(notebookId, rows); setAgents(rows); })
        // a read that fails (the workspace still being reached after a reload) is asked again; until then the

        .catch(() => { if (++tries < 3) window.setTimeout(read, 1500 * tries); else setAgents((held) => held ?? []); });
    };
    read();
  }, [notebookId]);

  useEffect(() => {
    const open = (request: string) => openNewAgent(openWindow, notebookId, t("mrnoteWorkspace.agents.new"), request);
    const asked = (event: Event) => {
      const request = (event as CustomEvent<OpenNewAgentDetail>).detail?.request;
      if (!request) return;
      event.preventDefault();
      open(request);
    };
    const waiting = takePendingAgentRequest();
    if (waiting) open(waiting);
    window.addEventListener(OPEN_NEW_AGENT_EVENT, asked);
    return () => window.removeEventListener(OPEN_NEW_AGENT_EVENT, asked);
  }, [notebookId, openWindow, t]);
  useEffect(() => {
    try { setClosed(window.localStorage.getItem(CLOSED_KEY) === "1"); } catch { /* remembered nowhere */ }
    // a list already held (this page's life, or this tab's last read) shows and is refreshed at once; a first read
    // waits for the first screen as before, its placeholder rows shown meanwhile
    const held = heldList(notebookId);
    setAgents(held);
    const stop = held !== null ? (load(), () => undefined) : afterFirstScreen(load);
    window.addEventListener(AGENTS_CHANGED_EVENT, load);
    return () => { stop(); window.removeEventListener(AGENTS_CHANGED_EVENT, load); };
  }, [load, notebookId]);
  const toggle = () => {
    setClosed((held) => {
      try { window.localStorage.setItem(CLOSED_KEY, held ? "0" : "1"); } catch { /* not kept */ }
      return !held;
    });
  };
  const newAgent = () => openNewAgent(openWindow, notebookId, t("mrnoteWorkspace.agents.new"));
  // the agent's one menu (AgentMenu), as in its window: ··· on the row's hover, or a right-click on it
  const [menu, setMenu] = useState<{ agent: Agent; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState<Agent | null>(null);
  const announce = () => window.dispatchEvent(new Event(AGENTS_CHANGED_EVENT));
  const failed = () => toast({ title: t("mrnoteWorkspace.agents.actionFailed") });
  const openAgent = (agent: Agent) => openWindow({ type: "agent", title: agent.name, meta: { notebookId, agentId: agent.id } });
  const menuAt = (agent: Agent, event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ agent, x: event.clientX, y: event.clientY });
  };
  const moreAt = (agent: Agent, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ agent, x: box.left, y: box.bottom + 4 });
  };
  return (
    <section className={rowStyles.group} data-testid="workspace-sidebar-section-agents" aria-label={t("mrnoteWorkspace.agents.section")}>
      <div className={sectionStyles.sectionHead}>
        <button type="button" className={sectionStyles.sectionToggle} onClick={toggle} aria-expanded={!closed} aria-controls="workspace-sidebar-agents" data-testid="agents-section-toggle">
          <span>{t("mrnoteWorkspace.agents.section")}</span>
          {closed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
        </button>
        <button type="button" className={sectionStyles.sectionAdd} aria-label={t("mrnoteWorkspace.agents.new")} title={t("mrnoteWorkspace.agents.new")} onClick={newAgent} data-testid="agents-new">
          <Plus size={13} aria-hidden="true" />
        </button>
      </div>
      <div id="workspace-sidebar-agents" className={styles.fold} data-closed={closed || undefined} aria-hidden={closed || undefined}>
        <div className={styles.foldInner}>
          {/* */}
          <SidebarRow data-testid="agents-new-row" tabIndex={closed ? -1 : undefined} icon={<SidebarGlyph kind="newChat" />} label={t("mrnoteWorkspace.agents.new")} onClick={newAgent} />
          {agents === null ? (
            <div aria-hidden="true" data-testid="agents-loading">
              <div className={styles.skeletonRow} />
              <div className={styles.skeletonRow} />
            </div>
          ) : null}
          {(agents ?? []).map((agent) => {
            const note = rowNote(agent, tt);
            return (
              <div key={agent.id} className={styles.agentRow} data-menu-open={menu?.agent.id === agent.id || undefined}>
                <SidebarRow data-testid="agents-row" data-agent-id={agent.id} tabIndex={closed ? -1 : undefined}
                  icon={<AgentIcon icon={agent.icon} className={styles.agentArt} />}
                  label={agent.name}
                  trailing={note ? <span className={styles.rowNote} data-tone={note.tone}>{note.text}</span> : undefined}
                  onClick={() => openAgent(agent)}
                  onContextMenu={(event) => menuAt(agent, event)} />
                <button type="button" className={styles.agentRowMore} tabIndex={closed ? -1 : undefined} aria-haspopup="menu"
                  aria-label={t("mrnoteWorkspace.agents.moreFor", { name: agent.name })} title={t("mrnoteWorkspace.agents.more")}
                  onClick={(event) => moreAt(agent, event)} data-testid="agents-row-more">
                  <MoreHorizontal size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {menu ? (
        <PointerContextMenu x={menu.x} y={menu.y} label={t("mrnoteWorkspace.agents.more")} testId="agents-row-menu" onClose={() => setMenu(null)}
          entries={agentMenuEntries(tt, menu.agent, {
            onNewChat: () => openAgent(menu.agent),
            onRunNow: () => void runAgent(menu.agent.id).then(() => openAgent(menu.agent)).catch(failed),
            onDuplicate: () => void duplicateAgent(menu.agent.id).then((copy) => { announce(); openAgent(copy); }).catch(failed),
            onSetEnabled: (enabled) => void updateAgent(menu.agent.id, { enabled }).then(announce).catch(failed),
            onDelete: () => setDeleting(menu.agent),
          })} />
      ) : null}
      {deleting ? (
        <AgentDeleteDialog t={tt} name={deleting.name} open onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const agent = deleting;
            setDeleting(null);
            void deleteAgent(agent.id).then(() => { announce(); toast({ title: t("mrnoteWorkspace.agents.deletedToast", { name: agent.name }) }); }).catch(failed);
          }} />
      ) : null}
    </section>
  );
}
