"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { Ellipsis, Globe, PlugZap, Plus, Search, Zap } from "@/components/office-ribbon/icons/houseIcons";
import { PointerContextMenu } from "@/components/ui/PointerContextMenu";
import type { BrowserSite, ConnectorProvider, McpServer, RecommendedServer } from "@/lib/mrnote-workspace/connectors";

import type { T } from "./agentForm";
import styles from "./ConnectionCatalogue.module.css";

export type CataloguePick =
  | { kind: "catalogue"; item: RecommendedServer }
  | { kind: "custom" }
  | { kind: "server"; server: McpServer }
  | { kind: "site"; site: BrowserSite }
  | { kind: "provider"; provider: ConnectorProvider }
  | { kind: "website" }
  | { kind: "webhook" };

const ICON_BASE = "/mrnote-workspace/connectors/";
let iconIndex: Promise<Record<string, string>> | null = null;
function loadIconIndex(): Promise<Record<string, string>> {
  iconIndex ??= fetch(`${ICON_BASE}index.json`).then((answer) => (answer.ok ? answer.json() : {})).catch(() => {
    iconIndex = null;
    return {};
  });
  return iconIndex;
}

export function useIconIndex(): Record<string, string> {
  const [index, setIndex] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void loadIconIndex().then((found) => { if (live) setIndex(found); });
    return () => { live = false; };
  }, []);
  return index;
}

/** A service's own mark, else the first letter of its name in the category's colour. */
export function Mark({ file, name }: { file?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!file || failed) return <span className={styles.letter}>{name.slice(0, 1)}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- a 20 px static mark (SVG or a small favicon), loaded with the dialog
  return <img className={styles.logo} src={`${ICON_BASE}${file}`} alt="" width={20} height={20} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />;
}

/** A catalogue card that MR Office's own sign-in stands for (catalogue id -> provider id). */
const PRESET_PROVIDER: Record<string, string> = { github: "github", linear: "linear", atlassian: "atlassian" };

/** What a first-party account reaches, when its products are just its own name. */
const PROVIDER_KIND: Record<string, string> = { slack: "messaging", github: "code", linear: "issues" };
function providerLine(t: T, provider: ConnectorProvider): string {
  // "Gmail, Calendar, Drive": a product named after its maker is said without the maker's name again
  const products = provider.products.filter((product) => product !== provider.name).map((product) => product.replace(`${provider.name} `, ""));
  if (products.length > 0) return products.join(", ");
  return PROVIDER_KIND[provider.id] ? t(`mrnoteWorkspace.agents.catalogue.kind.${PROVIDER_KIND[provider.id]}`) : provider.name;
}

const CATEGORY_ORDER = ["projects", "engineering", "knowledge", "design", "sales", "data", "finance", "meetings", "files"];
const TONES: Record<string, string> = {
  projects: "#4f46e5", engineering: "#0f766e", knowledge: "#7c3aed", design: "#db2777", sales: "#ea580c",
  data: "#0284c7", finance: "#15803d", meetings: "#b45309", files: "#475569",
};

function Tile({ icon, title, line, note, tone, brand, connected, onClick, testId, more }: {
  icon: ReactNode; title: string; line: string; tone?: string; brand?: boolean; onClick(): void; testId?: string;
  /** A second line said before connecting (Microsoft: a company account may need an admin's approval). */
  note?: string;

  connected?: boolean;
  /** The card's "…": another way to connect the same service. */
  more?: { label: string; menuLabel: string; onSelect(): void; testId?: string };
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className={styles.tileWrap} data-more={more ? "" : undefined}>
      <button type="button" className={styles.tile} onClick={onClick} data-testid={testId} data-connected={connected ? "" : undefined}>
        <span className={brand ? `${styles.mark} ${styles.brand}` : styles.mark} style={!brand && tone ? { background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone } : undefined} aria-hidden>{icon}</span>
        <span className={styles.text}><b>{title}</b><span>{line}</span>{note ? <span className={styles.note} data-testid={testId ? `${testId}-note` : undefined}>{note}</span> : null}</span>
      </button>
      {more ? (
        <button type="button" className={styles.more} aria-label={more.menuLabel} aria-haspopup="menu" aria-expanded={Boolean(menu)} title={more.menuLabel} data-testid={testId ? `${testId}-more` : undefined}
          onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom + 4 }); }}>
          <Ellipsis size={14} aria-hidden />
        </button>
      ) : null}
      {menu && more ? (
        <PointerContextMenu x={menu.x} y={menu.y} label={more.menuLabel} onClose={() => setMenu(null)}
          entries={[{ id: "alternative", label: more.label, onSelect: () => { setMenu(null); more.onSelect(); }, testId: more.testId }]} />
      ) : null}
    </div>
  );
}

export function ConnectionCatalogue({ t, recommended, mine, connected = [], sites, providers = [], website, webhook, onPick, onClose }: {
  t: T; recommended: readonly RecommendedServer[]; mine: readonly McpServer[]; sites: readonly BrowserSite[];

  connected?: readonly McpServer[];
  /** First-party accounts to offer: only providers configured on this server (the caller filters). */
  providers?: readonly ConnectorProvider[];
  website: boolean; webhook: boolean; onPick(pick: CataloguePick): void; onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const icons = useIconIndex();
  const presetByUrl = useMemo(() => new Map(recommended.map((item) => [item.url.replace(/\/+$/, ""), item.id])), [recommended]);
  const serverByUrl = useMemo(() => new Map(connected.map((server) => [server.url.replace(/\/+$/, ""), server])), [connected]);
  const words = query.trim().toLocaleLowerCase();
  const matches = (...texts: string[]) => !words || texts.some((text) => text.toLocaleLowerCase().includes(words));
  const sections = useMemo(() => CATEGORY_ORDER.map((category) => ({
    category,
    items: recommended.filter((item) => item.category === category
      && matches(item.name, t(`mrnoteWorkspace.agents.catalogue.kind.${item.kind}`), t(`mrnoteWorkspace.agents.catalogue.category.${category}`))),
  })).filter((section) => section.items.length > 0), [recommended, words]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownServers = mine.filter((server) => matches(server.name, server.url));
  const ownSites = sites.filter((site) => matches(site.domain));
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const standsFor = new Set(Object.values(PRESET_PROVIDER));
  // the accounts no catalogue card stands for get a section of their own
  const shownProviders = providers.filter((provider) => !standsFor.has(provider.id) && matches(provider.name, ...provider.products));
  const showWebsite = website && matches(t("mrnoteWorkspace.agents.connection.website"), t("mrnoteWorkspace.agents.browser.inAutomations"));
  const showWebhook = webhook && matches(t("mrnoteWorkspace.agents.triggerType.webhook"), t("mrnoteWorkspace.agents.webhook.platforms"));
  const nothing = sections.length === 0 && ownServers.length === 0 && ownSites.length === 0 && shownProviders.length === 0 && !showWebsite && !showWebhook;
  return (
    <OfficeDialogShell open title={t("mrnoteWorkspace.agents.addConnection")} description={t("mrnoteWorkspace.agents.catalogue.lead")}
      defaultActionLabel={t("mrnoteWorkspace.agents.close")} cancelActionLabel={t("mrnoteWorkspace.agents.close")} showCancelAction={false}
      onDefaultAction={onClose} onCancel={onClose} className={styles.dialog} bodyClassName={styles.body} testIdPrefix="agent-catalogue"
      tabStrip={(
        <label className={styles.search}>
          <Search size={14} aria-hidden />
          <input type="search" autoFocus value={query} placeholder={t("mrnoteWorkspace.agents.catalogue.search")} onChange={(event) => setQuery(event.target.value)} data-testid="agent-catalogue-search" />
        </label>
      )}>
      {ownServers.length > 0 || ownSites.length > 0 ? (
        <section className={styles.section}>
          <h4>{t("mrnoteWorkspace.agents.catalogue.yours")}</h4>
          <div className={styles.grid}>
            {ownServers.map((server) => {
              const file = icons[presetByUrl.get(server.url.replace(/\/+$/, "")) ?? ""];
              return (
                <Tile key={server.id} icon={file ? <Mark file={file} name={server.name} /> : <PlugZap size={16} />} brand={Boolean(file)} title={server.name}
                  line={t(`mrnoteWorkspace.agents.connection.status.${server.status}`)} onClick={() => onPick({ kind: "server", server })} testId="agent-catalogue-own-server" />
              );
            })}
            {ownSites.map((site) => (
              <Tile key={site.id} icon={<Globe size={16} />} title={site.domain} line={t("mrnoteWorkspace.agents.browser.signedIn")} onClick={() => onPick({ kind: "site", site })} testId="agent-catalogue-own-site" />
            ))}
          </div>
        </section>
      ) : null}
      {shownProviders.length > 0 ? (
        <section className={styles.section}>
          <h4>{t("mrnoteWorkspace.agents.catalogue.direct")}</h4>
          <div className={styles.grid}>
            {shownProviders.map((provider) => {
              const file = icons[`provider-${provider.id}`];
              const ready = provider.account?.status === "ready";
              return (
                <Tile key={provider.id} icon={<Mark file={file} name={provider.name} />} brand={Boolean(file)} title={provider.name}
                  line={ready ? `${provider.account?.display || provider.name} · ${t("mrnoteWorkspace.agents.connection.status.ready")}` : providerLine(t, provider)}
                  note={provider.id === "microsoft" && !ready ? t("mrnoteWorkspace.agents.connection.microsoftAdmin") : undefined}
                  tone="#475569" onClick={() => onPick({ kind: "provider", provider })} testId={`agent-connection-provider-${provider.id}`} />
              );
            })}
          </div>
        </section>
      ) : null}
      {showWebsite || showWebhook ? (
        <section className={styles.section}>
          <h4>MR Office</h4>
          <div className={styles.grid}>
            {showWebsite ? <Tile icon={<Globe size={16} />} title={t("mrnoteWorkspace.agents.connection.website")} line={t("mrnoteWorkspace.agents.browser.inAutomations")} tone="#0f766e" onClick={() => onPick({ kind: "website" })} testId="agent-connection-website" /> : null}
            {showWebhook ? <Tile icon={<Zap size={16} />} title={t("mrnoteWorkspace.agents.triggerType.webhook")} line={t("mrnoteWorkspace.agents.webhook.platforms")} tone="#0f766e" onClick={() => onPick({ kind: "webhook" })} testId="agent-connection-webhook" /> : null}
          </div>
        </section>
      ) : null}
      {sections.map((section) => (
        <section key={section.category} className={styles.section}>
          <h4>{t(`mrnoteWorkspace.agents.catalogue.category.${section.category}`)}</h4>
          <div className={styles.grid}>
            {section.items.map((item) => {
              // MR Office's own sign-in for this service, when configured here: the card's default
              const provider = providerById.get(PRESET_PROVIDER[item.id] ?? "");
              const ready = provider?.account?.status === "ready";
              // already connected as an MCP server: said, and picked as that server (no second copy)
              const server = provider ? undefined : serverByUrl.get(item.url.replace(/\/+$/, ""));
              return (
                <Tile key={item.id} icon={<Mark file={icons[item.id]} name={item.name} />} title={item.name}
                  line={ready ? `${provider?.account?.display || item.name} · ${t("mrnoteWorkspace.agents.connection.status.ready")}`
                    : server ? t(`mrnoteWorkspace.agents.connection.status.${server.status}`) : t(`mrnoteWorkspace.agents.catalogue.kind.${item.kind}`)}
                  tone={TONES[section.category]} brand={Boolean(icons[item.id])} connected={Boolean(server) || ready}
                  onClick={() => onPick(provider ? { kind: "provider", provider } : server ? { kind: "server", server } : { kind: "catalogue", item })} testId={`agent-connection-preset-${item.id}`}
                  more={provider ? { label: t("mrnoteWorkspace.agents.catalogue.useMcp"), menuLabel: t("mrnoteWorkspace.agents.more"), onSelect: () => onPick({ kind: "catalogue", item }), testId: `agent-connection-preset-${item.id}-mcp` } : undefined} />
              );
            })}
          </div>
        </section>
      ))}
      {nothing ? <p className={styles.none}>{t("mrnoteWorkspace.agents.mentionNone")}</p> : null}
      <section className={styles.section}>
        <div className={styles.grid}>
          <Tile icon={<Plus size={16} />} title={t("mrnoteWorkspace.agents.connection.custom")} line={t("mrnoteWorkspace.agents.catalogue.customLine")} onClick={() => onPick({ kind: "custom" })} testId="agent-connection-custom" />
        </div>
      </section>
    </OfficeDialogShell>
  );
}
