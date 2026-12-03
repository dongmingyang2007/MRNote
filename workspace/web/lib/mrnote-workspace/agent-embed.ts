

import { getObjectAdapter, registerObjectAdapter, type ObjectAdapter, type ObjectResolution } from "@/lib/workspace-objects/adapters";
import { agentEmbedAddress, type ObjectAddress } from "@/lib/workspace-objects/address";
import { registerInsertItems, type InsertContext } from "@/lib/workspace-objects/insert-registry";

import { agentCard, agentConversations, listAgents, type Agent, type AgentConversation } from "./agents";

function agentIdOf(address: ObjectAddress): string | null {
  return address.anchor?.kind === "agent.conversation" ? address.anchor.agentId : null;
}

async function resolveAgent(address: ObjectAddress, signal?: AbortSignal): Promise<ObjectResolution> {
  const id = agentIdOf(address);
  const base = { kind: "agent.conversation" as const, editor: "agent" as const, icon: "agent", version: null, modes: ["coedit", "link"] as const };
  if (!id) return { ...base, status: "deleted", title: "" };
  try {
    const card = await agentCard(id, signal);
    return { ...base, status: "ok", title: card.name };
  } catch {
    // a forbidden object carries no title (adapters' rule)
    return { ...base, status: "forbidden", title: "" };
  }
}

function cardMount(title: string) {
  return (host: HTMLElement) => {
    // the window embed's card (its stylesheet comes with the same extras): the agent's name in it
    const card = host.ownerDocument.createElement("div");
    card.className = "mr-window-embed-card";
    card.dataset.testid = "agent-embed-card";
    const name = host.ownerDocument.createElement("div");
    name.className = "mr-window-embed-card__title";
    name.textContent = title;
    card.appendChild(name);
    host.appendChild(card);
    return () => card.remove();
  };
}

export const agentObjectAdapter: ObjectAdapter = {
  resolve: (address, options) => resolveAgent(address, options?.signal),
  reveal: async () => false,
  snapshot: async (address, options) => {
    const resolved = await resolveAgent(address, options.signal);
    const title = resolved.status === "ok" ? resolved.title : "";
    const width = Math.max(240, Math.round(options.width || 640));
    return { type: "element", mount: cardMount(title), intrinsic: { width, height: 96 }, plain: title, version: null };
  },
  provisionalBox: () => ({ width: 640, height: 96 }),
  // an agent's card changes rarely: read again when the block is drawn again
  subscribe: () => () => undefined,
  mountEditable: async (address, element, context) => {
    const { mountAgentEmbed } = await import("@/components/mrnote-workspace/agents/AgentEmbed");
    return mountAgentEmbed(address, element, context);
  },
  exportFallback: async (address) => {
    const resolved = await resolveAgent(address);
    return { type: "text", text: resolved.status === "ok" ? resolved.title : "" };
  },
};

/** A small chooser over the reader's agents, then (optional) one of its shared conversations. DOM only (any host). */
function choose<T>(doc: Document, title: string, rows: readonly { label: string; value: T; testId: string }[], cancel: string): Promise<T | null> {
  return new Promise((resolve) => {
    const backdrop = doc.createElement("div");
    backdrop.className = "mr-window-chooser__backdrop";
    const dialog = doc.createElement("div");
    dialog.className = "mr-window-chooser";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", title);
    dialog.dataset.testid = "agent-embed-chooser";
    const heading = doc.createElement("div");
    heading.className = "mr-window-chooser__title";
    heading.textContent = title;
    const list = doc.createElement("div");
    list.className = "mr-window-chooser__list";
    list.setAttribute("role", "listbox");
    const done = (value: T | null) => { doc.removeEventListener("keydown", onKey, true); backdrop.remove(); resolve(value); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); done(null); } };
    for (const row of rows.slice(0, 200)) {
      const item = doc.createElement("button");
      item.type = "button";
      item.className = "mr-window-chooser__item";
      item.setAttribute("role", "option");
      item.textContent = row.label;
      item.dataset.testid = row.testId;
      item.addEventListener("click", () => done(row.value));
      list.appendChild(item);
    }
    const close = doc.createElement("button");
    close.type = "button";
    close.className = "mr-window-chooser__cancel";
    close.textContent = cancel;
    close.addEventListener("click", () => done(null));
    backdrop.addEventListener("mousedown", (event) => { if (event.target === backdrop) done(null); });
    dialog.append(heading, list, close);
    backdrop.appendChild(dialog);
    doc.body.appendChild(backdrop);
    doc.addEventListener("keydown", onKey, true);
    (list.querySelector("button") as HTMLElement | null)?.focus();
  });
}

export async function runAgentInsert(context: InsertContext, doc: Document = document): Promise<void> {
  const agents: Agent[] = await listAgents().catch(() => []);
  const cancel = context.translate("mrnoteWorkspace.meeting.action.cancel");
  const agent = await choose(doc, context.translate("mrnoteWorkspace.agents.embed.chooseAgent"),
    agents.map((item) => ({ label: item.name, value: item, testId: "agent-embed-choice" })), cancel);
  if (!agent) return;
  const shared: AgentConversation[] = (await agentConversations(agent.id).catch(() => [])).filter((row) => row.shared);
  let conversationId: string | null = null;
  if (shared.length > 0) {
    const own = "__own__";
    const picked = await choose<string>(doc, context.translate("mrnoteWorkspace.agents.embed.chooseConversation"), [
      { label: context.translate("mrnoteWorkspace.agents.embed.eachOwn"), value: own, testId: "agent-embed-own" },
      ...shared.map((row) => ({ label: row.title || row.id, value: row.id, testId: "agent-embed-shared-choice" })),
    ], cancel);
    if (picked === null) return;
    conversationId = picked === own ? null : picked;
  }
  await context.insertReference({ mode: "coedit", address: agentEmbedAddress(agent.notebook_id ?? context.host.notebookId, agent.id, conversationId ?? undefined) });
}

let installed = false;

/** The agent adapter and its "/" item (after the first screen, with the other extras). */
export function installAgentEmbeds(): void {
  if (!getObjectAdapter("agent")) registerObjectAdapter("agent", agentObjectAdapter);
  if (installed) return;
  installed = true;
  registerInsertItems([{
    id: "agent.embed",
    group: "embed",
    labelKey: "mrnoteWorkspace.agents.embed.insert",
    descriptionKey: "mrnoteWorkspace.agents.embed.insertHint",
    icon: "agent",
    keywords: ["agent", "custom agent", "assistant", "bot", "智能体", "代理", "助手", "机器人"],
    surfaces: ["document", "canvas"],
    run: (context) => runAgentInsert(context),
  }]);
}
