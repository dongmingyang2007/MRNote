/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";

const BASE = "/api/v1/mrnote-workspace/connectors";

export interface McpTool { name: string; title: string; description: string; read_only: boolean; destructive: boolean }
export interface McpServer {
  id: string; name: string; url: string; preset: string | null; auth: "none" | "token" | "oauth";
  status: "ready" | "needs_auth" | "error"; error: string | null; signed_in: boolean; issuer: string | null;
  server: { name?: string; version?: string } | null; tools: McpTool[]; tools_fetched_at: string | null;
}
/** A catalogue entry: an official remote MCP server (its category and the kind of thing it reaches name its words). */
export interface RecommendedServer { id: string; name: string; url: string; auth: "token" | "oauth" | "none"; category: string; kind: string; docs?: string }
/** An agent's use of a server: its tools are on unless listed in `off`; those in `ask` wait for approval. */


export interface AgentConnection { server_id: string; off: string[]; ask: string[]; allow?: string[] }

export const recommendedServers = () => apiGet<{ servers: RecommendedServer[] }>(`${BASE}/mcp/recommended`).then((answer) => answer.servers);
export const mcpServers = () => apiGet<{ servers: McpServer[] }>(`${BASE}/mcp`).then((answer) => answer.servers);
export const connectMcpServer = (input: { name?: string; url: string; auth: "none" | "token" | "oauth"; token?: string; preset?: string }) =>
  apiPost<McpServer>(`${BASE}/mcp`, input);
export const updateMcpServer = (id: string, input: { name?: string; token?: string }) => apiPatch<McpServer>(`${BASE}/mcp/${id}`, input);
export const forgetMcpServer = (id: string) => apiDelete<{ deleted: boolean }>(`${BASE}/mcp/${id}`);
export const refreshMcpServer = (id: string) => apiPost<McpServer>(`${BASE}/mcp/${id}/refresh`, {});
export const authorizeMcpServer = (id: string) => apiPost<{ authorize_url: string }>(`${BASE}/mcp/${id}/authorize`, {});

/** Open the sign-in in a popup and follow the server until it is signed in (or the popup is closed). */
export function signInMcpServer(id: string, onDone: (server: McpServer | null) => void): () => void {
  let stopped = false;
  let popup: Window | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const poll = async (left: number) => {
    if (stopped) return;
    const found = (await mcpServers().catch(() => [] as McpServer[])).find((server) => server.id === id) ?? null;
    if (found && found.status === "ready" && found.signed_in) { stopped = true; onDone(found); return; }
    if (left <= 0 || (popup && popup.closed && left < 395)) {
      // the popup closed: one last look, then give up
      stopped = true;
      onDone(found);
      return;
    }
    timer = setTimeout(() => void poll(left - 1), 1500);
  };
  popup = window.open("about:blank", "mrai-mcp-signin", "width=520,height=720");
  void authorizeMcpServer(id).then(({ authorize_url }) => {
    if (popup && !popup.closed) popup.location.href = authorize_url;
    else popup = window.open(authorize_url, "mrai-mcp-signin", "width=520,height=720");
    void poll(400);
  }).catch(() => { popup?.close(); stopped = true; onDone(null); });
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

// ── first-party accounts (CONTRACTS 15.5: Google, Slack, GitHub, Atlassian, Linear, Microsoft) ─────────────────

export interface ConnectorAccount {
  id: string; provider: string; display: string | null; status: "ready" | "expired" | "error" | string; error: string | null;
  sites: { id: string; name: string; url: string }[]; updated_at: string | null;
}
/** A provider; `configured`: its application's credentials are set on this server (never the credentials). */
export interface ConnectorProvider { id: string; name: string; products: string[]; configured: boolean; account: ConnectorAccount | null }
export const connectorProviders = () => apiGet<{ providers: ConnectorProvider[] }>(`${BASE}/providers`).then((answer) => answer.providers);
export const disconnectAccount = (id: string) => apiDelete<{ deleted: boolean }>(`${BASE}/accounts/${id}`);

/** Sign in to a provider in a popup and follow it until the account is there and ready (or the popup is closed). */
export function signInProvider(provider: string, onDone: (found: ConnectorProvider | null) => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const before = Date.now();
  let popup: Window | null = window.open("about:blank", "mrai-provider-signin", "width=520,height=720");
  const poll = async (left: number) => {
    if (stopped) return;
    const found = (await connectorProviders().catch(() => [] as ConnectorProvider[])).find((item) => item.id === provider) ?? null;
    const fresh = found?.account && found.account.status === "ready" && (!found.account.updated_at || Date.parse(found.account.updated_at) >= before - 5000);
    if (fresh) { stopped = true; popup?.close(); onDone(found); return; }
    if (left <= 0 || (popup && popup.closed)) { stopped = true; onDone(found?.account?.status === "ready" ? found : null); return; }
    timer = setTimeout(() => void poll(left - 1), 1500);
  };
  void apiPost<{ authorize_url: string }>(`${BASE}/oauth/${provider}/start`, {}).then(({ authorize_url }) => {
    if (popup && !popup.closed) popup.location.href = authorize_url;
    else popup = window.open(authorize_url, "mrai-provider-signin", "width=520,height=720");
    void poll(400);
  }).catch(() => { popup?.close(); stopped = true; onDone(null); });
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

// ── inbound webhooks (CONTRACTS 15.5 B2) ─────────────────────────────────────────────────────────

export interface AgentHook {
  id: string; agent_id: string; url: string; schema: Record<string, unknown> | null; rate_per_minute: number;
  received: number; last_received_at: string | null;
  /** Only in the answer that made the hook or rotated its secret. */
  secret?: string;
}
export const agentHook = (agentId: string) => apiGet<{ hook: AgentHook | null }>(`${BASE}/hooks/agent/${agentId}`).then((answer) => answer.hook);
export const makeAgentHook = (agentId: string, input: { schema?: Record<string, unknown> | null; rate_per_minute?: number } = {}) =>
  apiPost<{ hook: AgentHook }>(`${BASE}/hooks/agent/${agentId}`, input).then((answer) => answer.hook);
export const updateAgentHook = (agentId: string, input: { schema?: Record<string, unknown> | null; rate_per_minute?: number }) =>
  apiPatch<{ hook: AgentHook }>(`${BASE}/hooks/agent/${agentId}`, input).then((answer) => answer.hook);
export const deleteAgentHook = (agentId: string) => apiDelete<{ deleted: boolean }>(`${BASE}/hooks/agent/${agentId}`);

/** How a caller signs: v1=HMAC-SHA256(secret, "<timestamp>.<raw body>") in hex, with the timestamp header. */
export function hookSigningExample(url: string): string {
  return [
    "TS=$(date +%s)",
    "BODY='{\"title\":\"Hello\"}'",
    "SIG=v1=$(printf '%s.%s' \"$TS\" \"$BODY\" | openssl dgst -sha256 -hmac \"$SECRET\" -hex | sed 's/^.* //')",
    `curl -X POST '${url}' -H 'Content-Type: application/json' -H "X-MR-Timestamp: $TS" -H "X-MR-Signature: $SIG" -d "$BODY"`,
  ].join("\n");
}

// ── websites through the cloud browser (CONTRACTS 15.5 B3) ────────────────────────────────────

export interface BrowserSite { id: string; domain: string; status: "ready" | "expired"; kept: { cookies?: number; origins?: number }; last_used_at: string | null; updated_at: string | null }
export interface BrowserView { available: boolean; seq?: number; url?: string; title?: string; width?: number; height?: number; holder?: "person" | "ai"; frame?: string }
export type BrowserInput =
  | { kind: "click"; x: number; y: number }
  | { kind: "type"; text: string }
  | { kind: "key"; key: string }
  | { kind: "scroll"; x: number; y: number; dx: number; dy: number }
  | { kind: "navigate"; url: string }
  | { kind: "back" };

export const browserSites = () => apiGet<{ sites: BrowserSite[] }>(`${BASE}/browser/sites`).then((answer) => answer.sites);
export const startBrowserSignIn = (url: string) => apiPost<{ domain: string; url: string; title: string }>(`${BASE}/browser/sign-in`, { url });
export const browserView = (afterSeq?: number) => apiGet<BrowserView>(`${BASE}/browser/view${afterSeq !== undefined ? `?after_seq=${afterSeq}` : ""}`);
export const sendBrowserInput = (event: BrowserInput) => apiPost<void>(`${BASE}/browser/input`, { event });
export const setBrowserHolder = (holder: "person" | "ai") => apiPost<{ holder: string }>(`${BASE}/browser/holder`, { holder });
/** The sign-in was closed without saving: the cloud browser's machine is destroyed. */
export const closeBrowser = () => apiPost<void>(`${BASE}/browser/close`, {});
export const finishBrowserSignIn = (domain: string) => apiPost<BrowserSite>(`${BASE}/browser/sign-in/finish`, { domain });
export const forgetBrowserSite = (id: string) => apiDelete<{ deleted: boolean }>(`${BASE}/browser/sites/${id}`);

/** A connection a mail or Slack step needs (DESIGN-13 decision 4), as the person sees it named. */
export const connectorApp = (provider: string | null | undefined) => provider === "google" ? "Google" : provider === "slack" ? "Slack" : provider || "";
