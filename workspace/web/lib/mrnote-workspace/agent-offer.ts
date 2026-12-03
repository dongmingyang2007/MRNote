

export const AGENT_NEW_HREF = /^agent-new:(.{1,4000})$/s;
export const OPEN_NEW_AGENT_EVENT = "mrai:mrnote-workspace:open-new-agent";

export interface OpenNewAgentDetail {
  readonly request: string;
}

/** The request an `agent-new:` link carries, or null for any other link. */
export function agentOfferRequest(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const found = AGENT_NEW_HREF.exec(href.trim());
  if (!found) return null;
  let request = found[1];
  try {
    request = decodeURIComponent(request.replace(/\+/g, "%20"));
  } catch {
    // a request written without its encoding is still its words
  }
  request = request.trim().slice(0, 2000);
  return request || null;
}

let pending: string | null = null;

/** Ask the workspace to open a new agent's setup with `request`; kept for the Agents section when none listens yet. */
export function openNewAgent(request: string): void {
  if (typeof window === "undefined") return;
  const asked = new CustomEvent<OpenNewAgentDetail>(OPEN_NEW_AGENT_EVENT, { detail: { request }, cancelable: true });
  window.dispatchEvent(asked);
  pending = asked.defaultPrevented ? null : request;
}

/** The request asked for before the Agents section was there, once. */
export function takePendingAgentRequest(): string | null {
  const held = pending;
  pending = null;
  return held;
}
