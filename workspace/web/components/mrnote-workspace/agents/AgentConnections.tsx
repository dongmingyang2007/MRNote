"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import { ChevronDown, ExternalLink, Globe, PlugZap, Plus, RefreshCw, Trash2, X } from "@/components/office-ribbon/icons/houseIcons";
import {
  browserSites, forgetBrowserSite, type BrowserSite,
  connectorProviders, signInProvider, type ConnectorProvider,
  connectMcpServer, mcpServers, recommendedServers, refreshMcpServer, signInMcpServer,
  type AgentConnection, type McpServer, type RecommendedServer,
} from "@/lib/mrnote-workspace/connectors";
import { useMenuPresence } from "@/lib/use-menu-presence";

import { CloudBrowserSignIn } from "./AgentCloudBrowser";
import { ConnectionCatalogue, Mark, useIconIndex } from "./ConnectionCatalogue";
import type { T } from "./agentForm";
import type { AgentLend } from "@/lib/mrnote-workspace/agents";
import styles from "./AgentSettings.module.css";
import { Checkbox, Select } from "@/components/ui/FieldControls";

type ToolMode = "on" | "ask" | "off";

function modeOf(connection: AgentConnection, tool: string): ToolMode {
  return connection.off.includes(tool) ? "off" : connection.ask.includes(tool) ? "ask" : "on";
}

/** A tool's mode set by hand; its "always allow" (B32, given on an approval) goes with any change. */
function withMode(connection: AgentConnection, tool: string, mode: ToolMode): AgentConnection {
  const off = connection.off.filter((name) => name !== tool);
  const ask = connection.ask.filter((name) => name !== tool);
  const allow = (connection.allow ?? []).filter((name) => name !== tool);
  return { ...connection, off: mode === "off" ? [...off, tool] : off, ask: mode === "ask" ? [...ask, tool] : ask, ...(connection.allow ? { allow } : {}) };
}

function ConnectDialog({ t, seed, onClose, onConnected }: { t: T; seed: Partial<RecommendedServer> | null; onClose(): void; onConnected(server: McpServer): void }) {
  const [name, setName] = useState(seed?.name ?? "");
  const [url, setUrl] = useState(seed?.url ?? "");
  const [auth, setAuth] = useState<"oauth" | "token" | "none">(seed?.auth ?? "oauth");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const server = await connectMcpServer({ name: name.trim() || undefined, url: url.trim(), auth, token: auth === "token" ? token : undefined, preset: seed?.id });
      if (auth !== "oauth") {
        if (server.status !== "ready") { setError(server.error || t("mrnoteWorkspace.agents.connection.failed")); setBusy(false); return; }
        onConnected(server);
        return;
      }
      signInMcpServer(server.id, (signed) => {
        if (signed && signed.status === "ready") onConnected(signed);
        else { setError(signed?.error || t("mrnoteWorkspace.agents.connection.signInFailed")); setBusy(false); }
      });
    } catch (failure) {
      setError((failure as { message?: string })?.message || t("mrnoteWorkspace.agents.connection.failed"));
      setBusy(false);
    }
  };
  return (
    <OfficeDialogShell
      open={seed !== null}
      title={seed?.name ? t("mrnoteWorkspace.agents.connection.connectNamed", { name: seed.name }) : t("mrnoteWorkspace.agents.connection.custom")}
      description={t("mrnoteWorkspace.agents.connection.dialogLead")}
      defaultActionLabel={t(auth === "oauth" ? "mrnoteWorkspace.agents.connection.signIn" : "mrnoteWorkspace.agents.connection.connect")}
      cancelActionLabel={t("mrnoteWorkspace.agents.close")}
      defaultActionDisabled={busy || !url.trim() || (auth === "token" && !token.trim())}
      busy={busy}
      busyActionLabel={t(auth === "oauth" ? "mrnoteWorkspace.agents.connection.waiting" : "mrnoteWorkspace.agents.connection.connecting")}
      onDefaultAction={() => void connect()}
      onCancel={onClose}
      testIdPrefix="agent-connect"
    >
      <div className={od.field}>
        <label className={od.label} htmlFor="agent-mcp-name">{t("mrnoteWorkspace.agents.name")}</label>
        <input id="agent-mcp-name" type="text" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} data-testid="agent-connect-name" />
      </div>
      <div className={od.field}>
        <label className={od.label} htmlFor="agent-mcp-url">{t("mrnoteWorkspace.agents.connection.url")}</label>
        <input id="agent-mcp-url" type="url" value={url} placeholder="https://…/mcp" spellCheck={false} onChange={(event) => setUrl(event.target.value)} data-testid="agent-connect-url" />
      </div>
      <div className={od.field}>
        <label className={od.label} htmlFor="agent-mcp-auth">{t("mrnoteWorkspace.agents.connection.authLabel")}</label>
        <Select id="agent-mcp-auth" value={auth} onChange={(event) => setAuth(event.target.value as typeof auth)} data-testid="agent-connect-auth">
          <option value="oauth">{t("mrnoteWorkspace.agents.connection.auth.oauth")}</option>
          <option value="token">{t("mrnoteWorkspace.agents.connection.auth.token")}</option>
          <option value="none">{t("mrnoteWorkspace.agents.connection.auth.none")}</option>
        </Select>
      </div>
      {auth === "token" && (
        <div className={od.field}>
          <label className={od.label} htmlFor="agent-mcp-token">{t("mrnoteWorkspace.agents.connection.token")}</label>
          <input id="agent-mcp-token" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} data-testid="agent-connect-token" />
          <p className={od.hint}>{t("mrnoteWorkspace.agents.connection.tokenHint")}</p>
        </div>
      )}
      {seed?.docs ? <a className={od.link} href={seed.docs} target="_blank" rel="noopener noreferrer">{t("mrnoteWorkspace.agents.connection.docs")} <ExternalLink size={12} aria-hidden /></a> : null}
      {error ? <p className={od.error} role="alert">{error}</p> : null}
    </OfficeDialogShell>
  );
}

function ServerRow({ t, server, connection, disabled, narrowOnly = false, onChange, onRemove, onServer }: {
  t: T; server: McpServer | undefined; connection: AgentConnection; disabled: boolean;
  /** B27: not the maker -- a tool may be turned off or set to ask, never let do more */
  narrowOnly?: boolean;
  onChange(next: AgentConnection): void; onRemove(): void; onServer(next: McpServer): void;
}) {
  const [open, setOpen] = useState(false);
  const presence = useMenuPresence(open);
  const [busy, setBusy] = useState(false);
  const tools = server?.tools ?? [];
  const on = tools.filter((tool) => modeOf(connection, tool.name) !== "off").length;
  const status = !server ? "missing" : server.status;
  return (
    <div className={styles.connection} data-testid="agent-connection" data-status={status}>
      <div className={styles.listRow}>
        <span className={styles.rowIcon} aria-hidden><PlugZap size={14} /></span>
        <button type="button" className={styles.connectionHead} aria-expanded={open} onClick={() => setOpen((held) => !held)} disabled={!server}>
          <span className={styles.listLabel}>{server?.name ?? t("mrnoteWorkspace.agents.unavailable")}</span>
          <span className={styles.connectionState} data-status={status}>
            {status === "ready" ? t("mrnoteWorkspace.agents.connection.toolsOn", { on, total: tools.length }) : t(`mrnoteWorkspace.agents.connection.status.${status}`)}
          </span>
          {server ? <ChevronDown size={12} className={styles.chevron} data-open={open || undefined} aria-hidden /> : null}
        </button>
        {server && status !== "ready" && !disabled ? (
          <button type="button" className={styles.level} disabled={busy} data-testid="agent-connection-signin"
            onClick={() => {
              setBusy(true);
              if (server.auth === "oauth") signInMcpServer(server.id, (next) => { if (next) onServer(next); setBusy(false); });
              else void refreshMcpServer(server.id).then(onServer).finally(() => setBusy(false));
            }}>
            {t(server.auth === "oauth" ? "mrnoteWorkspace.agents.connection.signIn" : "mrnoteWorkspace.agents.connection.retry")}
          </button>
        ) : null}
        {server && status === "ready" && !disabled ? (
          <button type="button" className={styles.iconButton} disabled={busy} aria-label={t("mrnoteWorkspace.agents.connection.refresh")} title={t("mrnoteWorkspace.agents.connection.refresh")}
            onClick={() => { setBusy(true); void refreshMcpServer(server.id).then(onServer).finally(() => setBusy(false)); }}>
            <RefreshCw size={13} aria-hidden />
          </button>
        ) : null}
        {!disabled && <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} onClick={onRemove} data-testid="agent-connection-remove"><X size={13} aria-hidden /></button>}
      </div>
      {presence.mounted && server ? (
        <div className={styles.toolList} data-state={presence.state}>
          {server.error && status !== "ready" ? <p className={styles.muted}>{server.error}</p> : null}
          {tools.length === 0 ? <p className={styles.muted}>{t("mrnoteWorkspace.agents.connection.noTools")}</p> : tools.map((tool) => {
            const mode = modeOf(connection, tool.name);
            return (
              <div key={tool.name} className={styles.toolRow} data-testid="agent-connection-tool">
                <div className={styles.rowText}>
                  <div className={styles.toolName}>{tool.title || tool.name}{tool.read_only ? <span className={styles.toolTag}>{t("mrnoteWorkspace.agents.connection.readOnly")}</span> : null}{tool.destructive ? <span className={styles.toolTag} data-tone="warn">{t("mrnoteWorkspace.agents.connection.destructive")}</span> : null}{mode === "on" && !tool.read_only && (connection.allow ?? []).includes(tool.name) ? <span className={styles.toolTag} data-testid="agent-tool-always">{t("mrnoteWorkspace.agents.connection.alwaysAllowed")}</span> : null}</div>
                  {tool.description ? <div className={styles.rowHint}>{tool.description.slice(0, 160)}</div> : null}
                </div>
                <div className={styles.segments} role="radiogroup" aria-label={tool.name}>
                  {(["on", "ask", "off"] as const).map((value) => (
                    <button key={value} type="button" role="radio" aria-checked={mode === value} data-on={mode === value || undefined}
                      disabled={disabled || (narrowOnly && (mode === "off" ? value !== "off" : mode === "ask" && value === "on"))}
                      onClick={() => onChange(withMode(connection, tool.name, value))} data-testid={`agent-tool-${value}`}>
                      {t(`mrnoteWorkspace.agents.connection.mode.${value}`)}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SiteRow({ t, domain, site, disabled, onRemove, onSignIn, onRevoke }: {
  t: T; domain: string; site: BrowserSite | undefined; disabled: boolean; onRemove(): void; onSignIn(): void; onRevoke(): void;
}) {
  const status = !site ? "missing" : site.status === "ready" ? "ready" : "needs_auth";
  return (
    <div className={styles.connection} data-testid="agent-site" data-status={status}>
      <div className={styles.listRow}>
        <span className={styles.rowIcon} aria-hidden><Globe size={14} /></span>
        <span className={styles.listLabel}>{domain}</span>
        <span className={styles.connectionState} data-status={status}>
          {status === "ready" ? t("mrnoteWorkspace.agents.browser.signedIn") : t(status === "missing" ? "mrnoteWorkspace.agents.connection.status.missing" : "mrnoteWorkspace.agents.browser.expired")}
        </span>
        {!disabled && status !== "ready" ? <button type="button" className={styles.level} onClick={onSignIn} data-testid="agent-site-signin">{t("mrnoteWorkspace.agents.connection.signIn")}</button> : null}
        {!disabled && site ? (
          <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.browser.revoke")} title={t("mrnoteWorkspace.agents.browser.revoke")} onClick={onRevoke} data-testid="agent-site-revoke">
            <Trash2 size={13} aria-hidden />
          </button>
        ) : null}
        {!disabled && <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} onClick={onRemove}><X size={13} aria-hidden /></button>}
      </div>
    </div>
  );
}

function AccountRow({ t, provider, file, disabled, busy, onSignIn, onRemove }: {
  t: T; provider: ConnectorProvider; file?: string; disabled: boolean; busy: boolean; onSignIn(): void; onRemove(): void;
}) {
  const status = !provider.configured ? "missing" : provider.account?.status === "ready" ? "ready" : "needs_auth";
  return (
    <div className={styles.connection} data-testid="agent-account" data-provider={provider.id} data-status={status}>
      <div className={styles.listRow}>
        <span className={styles.rowIcon} aria-hidden><Mark file={file} name={provider.name} /></span>
        <span className={styles.listLabel}>{provider.name}{provider.account?.display ? <span className={styles.muted}> · {provider.account.display}</span> : null}</span>
        <span className={styles.connectionState} data-status={status}>
          {busy ? t("mrnoteWorkspace.agents.account.signingIn") : t(`mrnoteWorkspace.agents.connection.status.${status}`)}
        </span>
        {!disabled && status === "needs_auth" && !busy ? <button type="button" className={styles.level} onClick={onSignIn} data-testid="agent-account-signin">{t("mrnoteWorkspace.agents.connection.signIn")}</button> : null}
        {!disabled && <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} onClick={onRemove}><X size={13} aria-hidden /></button>}
      </div>
    </div>
  );
}

export function AgentConnections({ t, connections, disabled, onChange, sites: attachedSites = [], onSites, onWebhook, hasWebhook, accounts = [], onAccounts, lend, onLend }: {
  t: T; connections: readonly AgentConnection[]; disabled: boolean; onChange(next: AgentConnection[]): void;
  /** The websites (cloud browser, B3) this agent may open, and how to change them. */
  sites?: readonly string[]; onSites?(next: string[]): void;
  /** The catalogue's Webhook: adds the agent's webhook trigger (B2). */
  onWebhook?(): void; hasWebhook?: boolean;
  /** The first-party accounts (provider ids) this agent uses, and how to change them. */
  accounts?: readonly string[]; onAccounts?(next: string[]): void;
  /** What the maker lends to the people using the agent; `onLend` only for the maker (no one else lends). */
  lend?: AgentLend; onLend?(next: AgentLend): void;
}) {
  const icons = useIconIndex();
  // lending); its other editors may take away
  const narrowOnly = !onLend;
  const [providers, setProviders] = useState<ConnectorProvider[]>([]);
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<BrowserSite[]>([]);
  const [signIn, setSignIn] = useState<{ site?: string } | null>(null);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [recommended, setRecommended] = useState<RecommendedServer[]>([]);
  const [catalogue, setCatalogue] = useState(false);
  const [seed, setSeed] = useState<Partial<RecommendedServer> | null>(null);
  const load = useCallback(() => { void mcpServers().then(setServers).catch(() => setServers([])); }, []);
  useEffect(() => {
    load();
    void recommendedServers().then(setRecommended).catch(() => setRecommended([]));
    void browserSites().then(setSignedIn).catch(() => setSignedIn([]));
    void connectorProviders().then(setProviders).catch(() => setProviders([]));
  }, [load]);
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const signInTo = (provider: ConnectorProvider) => {
    setSigningIn(provider.id);
    setAccountError(null);
    signInProvider(provider.id, (found) => {
      setSigningIn(null);
      if (found) {
        setProviders((held) => held.map((item) => (item.id === found.id ? found : item)));
        if (onAccounts && !accounts.includes(found.id)) onAccounts([...accounts, found.id]);
      } else {
        setAccountError(t("mrnoteWorkspace.agents.account.failed", { name: provider.name }));
      }
    });
  };
  const siteByDomain = new Map(signedIn.map((site) => [site.domain, site]));
  const byId = useMemo(() => new Map(servers.map((server) => [server.id, server])), [servers]);
  const used = new Set(connections.map((item) => item.server_id));
  const attach = (server: McpServer) => onChange([...connections.filter((item) => item.server_id !== server.id), { server_id: server.id, off: [], ask: server.tools.filter((tool) => !tool.read_only).map((tool) => tool.name) }]);
  return (
    <>
      <div className={styles.list}>
        {connections.map((connection) => (
          <ServerRow key={connection.server_id} t={t} server={byId.get(connection.server_id)} connection={connection} disabled={disabled} narrowOnly={narrowOnly}
            onServer={(next) => setServers((held) => held.map((item) => (item.id === next.id ? next : item)))}
            onChange={(next) => onChange(connections.map((item) => (item.server_id === next.server_id ? next : item)))}
            onRemove={() => onChange(connections.filter((item) => item.server_id !== connection.server_id))} />
        ))}
        {attachedSites.map((domain) => (
          <SiteRow key={domain} t={t} domain={domain} site={siteByDomain.get(domain)} disabled={disabled}
            onSignIn={() => setSignIn({ site: domain })}
            onRevoke={() => {
              const held = siteByDomain.get(domain);
              if (!held) return;
              void forgetBrowserSite(held.id).then(() => {
                setSignedIn((list) => list.filter((item) => item.id !== held.id));
                onSites?.(attachedSites.filter((item) => item !== domain));
              }).catch(() => undefined);
            }}
            onRemove={() => onSites?.(attachedSites.filter((item) => item !== domain))} />
        ))}
        {accounts.map((id) => {
          const provider = providerById.get(id) ?? { id, name: id, products: [], configured: false, account: null };
          return (
            <AccountRow key={id} t={t} provider={provider} file={icons[`provider-${id}`]} disabled={disabled} busy={signingIn === id}
              onSignIn={() => signInTo(provider)} onRemove={() => onAccounts?.(accounts.filter((item) => item !== id))} />
          );
        })}
        {accountError ? <p className={styles.cardError} role="alert" data-testid="agent-account-error">{accountError}</p> : null}
        {onLend && (connections.length > 0 || attachedSites.length > 0 || accounts.length > 0) ? (
          // by default each person using the agent uses their own sign-ins; the maker may lend one of theirs
          <div className={styles.lend} data-testid="agent-lend">
            <p className={styles.lendHint}>{t("mrnoteWorkspace.agents.lend.hint")}</p>
            {[
              ...connections.map((item) => ({ key: "connections" as const, id: item.server_id, name: byId.get(item.server_id)?.name ?? item.server_id })),
              ...attachedSites.map((domain) => ({ key: "browser_sites" as const, id: domain, name: domain })),
              ...accounts.map((id) => ({ key: "accounts" as const, id, name: providerById.get(id)?.name ?? id })),
            ].map((item) => {
              const held = lend?.[item.key] ?? [];
              const on = held.includes(item.id);
              return (
                <label key={`${item.key}:${item.id}`} className={styles.lendRow}>
                  <Checkbox checked={on} disabled={disabled} data-testid="agent-lend-item" data-kind={item.key}
                    onChange={() => onLend({ ...(lend ?? {}), [item.key]: on ? held.filter((x) => x !== item.id) : [...held, item.id] })} />
                  <span>{t("mrnoteWorkspace.agents.lend.item", { name: item.name })}</span>
                </label>
              );
            })}
          </div>
        ) : null}
        {!disabled && !narrowOnly && (
          <button type="button" className={styles.add} data-testid="agent-connection-add"
            onClick={() => setCatalogue(true)}>
            <Plus size={14} aria-hidden /><span>{t("mrnoteWorkspace.agents.addConnection")}</span>
          </button>
        )}
      </div>
      {catalogue ? (
        <ConnectionCatalogue t={t} recommended={recommended}
          mine={servers.filter((server) => !used.has(server.id))} connected={servers}
          sites={onSites ? signedIn.filter((site) => !attachedSites.includes(site.domain)) : []}
          providers={onAccounts ? providers.filter((provider) => provider.configured && !accounts.includes(provider.id)) : []}
          onClose={() => setCatalogue(false)}
          onPick={(pick) => {
            setCatalogue(false);
            // one already on this agent stays as it is (its tools' settings kept)
            if (pick.kind === "server") { if (!used.has(pick.server.id)) attach(pick.server); }
            else if (pick.kind === "site") onSites?.([...attachedSites, pick.site.domain]);
            else if (pick.kind === "provider") {
              if (pick.provider.account?.status === "ready") onAccounts?.([...accounts, pick.provider.id]);
              else signInTo(pick.provider);
            }
            else if (pick.kind === "website") setSignIn({});
            else if (pick.kind === "webhook") onWebhook?.();
            else setSeed(pick.kind === "catalogue" ? pick.item : {});
          }}
          website={Boolean(onSites)} webhook={Boolean(onWebhook) && !hasWebhook} />
      ) : null}
      {signIn ? (
        <CloudBrowserSignIn key={signIn.site ?? "new"} t={t} open site={signIn.site} onClose={() => setSignIn(null)}
          onSaved={(site) => {
            setSignIn(null);
            setSignedIn((held) => [...held.filter((item) => item.id !== site.id), site]);
            if (onSites && !attachedSites.includes(site.domain)) onSites([...attachedSites, site.domain]);
          }} />
      ) : null}
      <ConnectDialog key={seed ? `${seed.id ?? "custom"}:${seed.url ?? ""}` : "closed"} t={t} seed={seed} onClose={() => setSeed(null)}
        onConnected={(server) => { setSeed(null); setServers((held) => [...held.filter((item) => item.id !== server.id), server]); attach(server); }} />
    </>
  );
}
