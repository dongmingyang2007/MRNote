"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";

import UserAvatar from "@/components/console/UserAvatar";
import { GlassButton } from "@/components/console/glass/GlassButton";
import { ConceptArtwork } from "@/components/notebook/art/ConceptArtwork";
import sheet from "@/components/notebook/PagePermissionSheet.module.css";
import { OfficeDialogShell } from "@/components/office-ribbon/OfficeDialogShell";
import { officeDialogClassName, officeDialogParts as od } from "@/components/office-ribbon/officeDialogChrome";
import { ChevronDown, Lock, X } from "@/components/office-ribbon/icons/houseIcons";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import {
  agentShares, agentVersions, changedSections, grantName, restoreAgentVersion, setAgentShares, transferAgentOwner, workspaceMembers,
  type Agent, type AgentVersion,
} from "@/lib/mrnote-workspace/agents";

import type { T } from "./agentForm";
import page from "./AgentSettings.module.css";
import styles from "./AgentHistory.module.css";

const SHOWN = 3;
type Level = "use" | "edit" | "full";
const LEVELS: readonly Level[] = ["use", "edit", "full"];

/** The settings' parts a version changed, from the difference with the one before. */
function sectionsOf(before: Partial<Agent> | null, after: Partial<Agent>): string[] {
  if (!before) return [];
  const parts = changedSections(before, after);
  const out: string[] = [];
  if (parts.has("name") || parts.has("icon") || parts.has("description")) out.push("identity");
  if (parts.has("triggers")) out.push("triggers");
  if (parts.has("instructions")) out.push("instructions");
  if (parts.has("access")) out.push("access");
  const advanced = ["model", "approval_mode", "memory_enabled", "options"]
    .some((key) => JSON.stringify((before as Record<string, unknown>)[key]) !== JSON.stringify((after as Record<string, unknown>)[key]));
  if (advanced) out.push("advanced");
  return out;
}

function sectionLabel(t: T, part: string): string {
  return part === "identity" ? t("mrnoteWorkspace.agents.version.identity")
    : part === "triggers" ? t("mrnoteWorkspace.agents.card.triggers")
    : part === "instructions" ? t("mrnoteWorkspace.agents.instructions")
    : part === "access" ? t("mrnoteWorkspace.agents.toolsAndAccess")
    : t("mrnoteWorkspace.agents.card.advanced");
}

/** One part's value, as words, for the difference view. */
function valueOf(part: string, config: Partial<Agent>): string {
  if (part === "identity") return [config.name, config.description].filter(Boolean).join(" · ");
  if (part === "instructions") { const text = String(config.instructions ?? "").replace(/\s+/g, " ").trim(); return text.length > 160 ? `${text.slice(0, 160)}…` : text; }
  if (part === "triggers") return (config.triggers ?? []).map((trigger) => String((trigger as { type?: string }).type ?? "")).join(", ");
  if (part === "access") return [...(config.access ?? []).map((grant) => grant.title || grant.id), ...(config.web_access ? ["web"] : [])].join(", ");
  return [config.model || "auto", config.approval_mode, config.memory_enabled ? "memory" : ""].filter(Boolean).join(" · ");
}

function relative(locale: string, at: string | null): string {
  if (!at) return "";
  const seconds = (new Date(at).getTime() - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of steps) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  return format.format(Math.round(seconds), "second");
}

function Difference({ t, parts, before, after }: { t: T; parts: string[]; before: Partial<Agent>; after: Partial<Agent> }) {
  if (parts.length === 0) return <p className={styles.same}>{t("mrnoteWorkspace.agents.version.same")}</p>;
  return (
    <dl className={styles.diff} data-testid="agent-version-diff">
      {parts.map((part) => (
        <div key={part} className={styles.diffRow}>
          <dt>{sectionLabel(t, part)}</dt>
          <dd><span className={styles.before}>{valueOf(part, before) || "—"}</span><span className={styles.after}>{valueOf(part, after) || "—"}</span></dd>
        </div>
      ))}
    </dl>
  );
}

export function AgentVersions({ t, agent, onRestored }: { t: T; agent: Agent; onRestored(agent: Agent): void }) {
  const locale = useLocale();
  const [versions, setVersions] = useState<AgentVersion[]>([]);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<{ version: number; mode: "diff" | "restore" } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void agentVersions(agent.id).then(setVersions).catch(() => setVersions([])); }, [agent.id, agent.version]);
  const current = versions.find((item) => item.version === agent.version)?.config ?? versions[0]?.config ?? {};
  const shown = all ? versions : versions.slice(0, SHOWN);
  return (
    <section className={`${page.block} ${styles.card}`} data-testid="agent-versions">
      <header className={styles.head}>
        <ConceptArtwork kind="versions" className={styles.headArt} />
        <h3>{t("mrnoteWorkspace.agents.tab.versions")}</h3>
      </header>
      <ol className={styles.timeline}>
        {shown.map((item) => {
          const index = versions.indexOf(item);
          const previous = versions[index + 1] ?? null;
          const parts = sectionsOf(previous?.config ?? null, item.config);
          const summary = !previous ? t("mrnoteWorkspace.agents.version.created")
            : parts.length === 0 ? t("mrnoteWorkspace.agents.version.same")
            : t("mrnoteWorkspace.agents.version.changed", { sections: parts.map((part) => sectionLabel(t, part)).join(locale.startsWith("zh") || locale.startsWith("ja") ? "、" : ", ") });
          const isCurrent = item.version === agent.version;
          const expanded = open?.version === item.version ? open.mode : null;
          return (
            <li key={item.version} className={styles.entry} data-current={isCurrent || undefined} data-testid="agent-version">
              <span className={styles.avatar} aria-hidden>
                <UserAvatar size={24} name={item.author?.name ?? ""} email={item.author?.email ?? ""} />
              </span>
              <div className={styles.entryText}>
                <div className={styles.entryLine}>
                  <b>{item.author?.name || t("mrnoteWorkspace.agents.version.someone")}</b>
                  <time dateTime={item.created_at ?? undefined} title={item.created_at ? new Date(item.created_at).toLocaleString(locale) : undefined}>{relative(locale, item.created_at)}</time>
                  <span className={styles.summary} title={summary}>{summary}</span>
                  {isCurrent ? <span className={styles.currentTag}>{t("mrnoteWorkspace.agents.current")}</span> : null}
                  <span className={styles.actions}>
                    {previous ? (
                      <button type="button" className={styles.small} aria-expanded={expanded === "diff"} data-testid="agent-version-see"
                        onClick={() => setOpen(expanded === "diff" ? null : { version: item.version, mode: "diff" })}>
                        {t(expanded === "diff" ? "mrnoteWorkspace.agents.version.hideDiff" : "mrnoteWorkspace.agents.version.diff")}
                      </button>
                    ) : null}
                    {!isCurrent && agent.your_level !== "use" ? (
                      <button type="button" className={styles.small} data-testid="agent-version-restore"
                        onClick={() => setOpen(expanded === "restore" ? null : { version: item.version, mode: "restore" })}>
                        {t("mrnoteWorkspace.agents.restore")}
                      </button>
                    ) : null}
                  </span>
                </div>
                {expanded === "diff" && previous ? <Difference t={t} parts={parts} before={previous.config} after={item.config} /> : null}
                {expanded === "restore" ? (
                  <div className={styles.preview} data-testid="agent-version-preview">
                    <p>{t("mrnoteWorkspace.agents.version.restorePreview")}</p>
                    <Difference t={t} parts={sectionsOf(current, item.config)} before={current} after={item.config} />
                    <div className={styles.previewActions}>
                      <GlassButton size="compact" variant="secondary" onClick={() => setOpen(null)}>{t("mrnoteWorkspace.agents.version.cancel")}</GlassButton>
                      <GlassButton size="compact" variant="primary" disabled={busy} data-testid="agent-version-restore-confirm"
                        onClick={() => { setBusy(true); void restoreAgentVersion(agent.id, item.version).then((next) => { setOpen(null); onRestored(next); }).finally(() => setBusy(false)); }}>
                        {t("mrnoteWorkspace.agents.version.restoreTo")}
                      </GlassButton>
                    </div>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {versions.length > SHOWN ? (
        <button type="button" className={`${page.linkButton} ${styles.more}`} onClick={() => setAll((held) => !held)} data-testid="agent-versions-all">
          {all ? t("mrnoteWorkspace.agents.version.showFewer") : t("mrnoteWorkspace.agents.version.showAll", { count: versions.length })}
        </button>
      ) : null}
    </section>
  );
}

function RoleChooser({ t, value, disabled, onPick, label }: { t: T; value: Level; disabled: boolean; onPick(level: Level): void; label: string }) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event: PointerEvent) => { if (!host.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div ref={host} className={styles.role}>
      <button type="button" className={styles.roleButton} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        onClick={() => setOpen((held) => !held)} data-testid="agent-share-role">
        {t(`mrnoteWorkspace.agents.share.${value}`)}<ChevronDown size={12} aria-hidden />
      </button>
      {open ? (
        <div className={`${officeDialogClassName({ pane: true })} ${styles.roleMenu}`} role="listbox" aria-label={label}>
          <div className={od.choices}>
            {LEVELS.map((level) => (
              <button key={level} type="button" role="option" aria-selected={level === value} className={od.choice} data-testid={`agent-share-role-${level}`}
                onClick={() => { setOpen(false); onPick(level); }}>
                <span className={styles.choiceText}>
                  <b>{t(`mrnoteWorkspace.agents.share.${level}`)}</b>
                  <small>{t(`mrnoteWorkspace.agents.share.${level}Hint`)}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** B26: the sensitive things the agent reaches, in words, for the warning before it is shared. */
export function sharingReach(t: T, agent: Agent): string[] {
  const edits = agent.access.filter((grant) => grant.level === "edit").map((grant) => grantName(t, grant));
  const through = agent.access.filter((grant) => grant.through_by).map((grant) => grantName(t, grant));
  const lend = agent.options?.lend ?? {};
  const lent = [...(lend.accounts ?? []), ...(lend.browser_sites ?? []), ...((lend.connections ?? []).length ? [`MCP × ${(lend.connections ?? []).length}`] : [])];
  const domains = agent.options?.allow_all_urls ? ["*"] : agent.options?.trusted_domains ?? [];
  return [
    ...(edits.length ? [t("mrnoteWorkspace.agents.share.reachEdits", { names: edits.join(", ") })] : []),
    ...(through.length ? [t("mrnoteWorkspace.agents.through.listed", { names: through.join(", ") })] : []),
    ...(lent.length ? [t("mrnoteWorkspace.agents.lend.shared", { names: lent.join(", ") })] : []),
    ...(domains.length ? [t("mrnoteWorkspace.agents.share.reachDomains", { names: domains.join(", ") })] : []),
    ...(agent.approval_mode === "auto" ? [t("mrnoteWorkspace.agents.share.reachAuto")] : []),
  ];
}

export function AgentSharing({ t, agent, onTransferred }: { t: T; agent: Agent; onTransferred?(next: Agent): void }) {
  const [shares, setShares] = useState<{ user_id: string; level: Level; name: string; email?: string }[]>([]);
  const [members, setMembers] = useState<{ user_id: string; display_name: string; email: string; is_self: boolean }[]>([]);
  const [query, setQuery] = useState("");
  const manage = agent.your_level === "owner" || agent.your_level === "full";
  useEffect(() => {
    void agentShares(agent.id).then(setShares).catch(() => setShares([]));
    if (manage) void workspaceMembers().then(setMembers).catch(() => setMembers([]));
  }, [agent.id, manage]);
  const others = useMemo(() => members.filter((member) => !member.is_self && member.user_id !== agent.created_by && !shares.some((share) => share.user_id === member.user_id)), [members, shares, agent.created_by]);
  const found = query.trim() ? others.filter((member) => `${member.display_name} ${member.email}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6) : [];
  const save = (next: typeof shares) => { void setAgentShares(agent.id, next.map(({ user_id, level }) => ({ user_id, level }))).then(setShares); };
  const [managing, setManaging] = useState(false);
  const lend = agent.options?.lend ?? {};
  const lent = [...(lend.accounts ?? []), ...(lend.browser_sites ?? []), ...((lend.connections ?? []).length ? [`MCP × ${(lend.connections ?? []).length}`] : [])];

  const through = agent.access.filter((grant) => grant.through_by).map((grant) => grantName(t, grant));
  const owner = agent.your_level === "owner";
  const [handing, setHanding] = useState<{ user_id: string; name: string } | null>(null);
  // read through it, what is lent, where it may call out and that it asks nobody
  const reach = useMemo(() => sharingReach(t, agent), [t, agent]);
  const [inviting, setInviting] = useState<{ name: string; next: typeof shares } | null>(null);
  const handOver = (userId: string, name: string) => setHanding({ user_id: userId, name });
  return (
    <section className={`${page.block} ${styles.card}`} data-testid="agent-sharing">
      <div className={styles.shareLine}>
        <ConceptArtwork kind="people" className={styles.headArt} />
        <h3>{t("mrnoteWorkspace.agents.tab.sharing")}</h3>
        <span className={styles.faces} aria-label={shares.map((share) => share.name).join(", ")}>
          {shares.slice(0, 5).map((share) => (
            <span key={share.user_id} className={styles.face}><UserAvatar size={24} name={share.name} email={share.email ?? ""} /></span>
          ))}
          {shares.length > 5 ? <span className={styles.faceMore}>+{shares.length - 5}</span> : null}
          {shares.length === 0 ? <span className={styles.same}>{t("mrnoteWorkspace.agents.sharedWithNobody")}</span> : null}
        </span>
        <span className={styles.runsAs} title={t("mrnoteWorkspace.agents.share.runsAsEach")}><Lock size={11} aria-hidden />{t("mrnoteWorkspace.agents.share.runsAsEach")}</span>
        {manage ? <button type="button" className={styles.small} onClick={() => setManaging(true)} data-testid="agent-share-manage">{t("mrnoteWorkspace.agents.share.manage")}</button> : null}
      </div>
      {lent.length > 0 ? (

        <p className={styles.lentNote} role="note" data-testid="agent-share-lent">{t("mrnoteWorkspace.agents.lend.shared", { names: lent.join(", ") })}</p>
      ) : null}
      {through.length > 0 ? (
        <p className={styles.lentNote} role="note" data-testid="agent-share-through">{t("mrnoteWorkspace.agents.through.listed", { names: through.join(", ") })}</p>
      ) : null}
      <OfficeDialogShell open={managing} title={t("mrnoteWorkspace.agents.tab.sharing")} description={t("mrnoteWorkspace.agents.share.runsAsEach")}
        defaultActionLabel={t("mrnoteWorkspace.agents.close")} showCancelAction={false} cancelActionLabel={t("mrnoteWorkspace.agents.close")}
        onDefaultAction={() => setManaging(false)} onCancel={() => setManaging(false)} testIdPrefix="agent-share-dialog">
      {manage ? (
        <div className={styles.invite}>
          <input type="search" value={query} placeholder={t("mrnoteWorkspace.agents.share.invite")} aria-label={t("mrnoteWorkspace.agents.share.invite")}
            onChange={(event) => setQuery(event.target.value)} data-testid="agent-share-invite" />
          {found.length > 0 ? (
            <div className={styles.suggestions} role="listbox">
              {found.map((member) => (
                <button key={member.user_id} type="button" role="option" aria-selected={false} className={`${sheet.row} ${sheet.memberRow} ${styles.suggestion}`}
                  onClick={() => {
                    setQuery("");
                    const next = [...shares, { user_id: member.user_id, level: "use" as Level, name: member.display_name, email: member.email }];
                    // B26: what it reaches is listed and confirmed before it is shared
                    if (reach.length > 0) setInviting({ name: member.display_name, next }); else save(next);
                  }}>
                  <span className={sheet.avatar} aria-hidden><UserAvatar size={28} name={member.display_name} email={member.email} /></span>
                  <span className={sheet.rowCopy}><strong>{member.display_name}</strong><small>{member.email}</small></span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={styles.people}>
        {shares.length === 0 ? <p className={styles.same}>{t("mrnoteWorkspace.agents.sharedWithNobody")}</p> : null}
        {shares.map((share) => (
          <div key={share.user_id} className={`${sheet.row} ${sheet.memberRow}`} data-testid="agent-share">
            <span className={sheet.avatar} aria-hidden><UserAvatar size={32} name={share.name} email={share.email ?? ""} /></span>
            <span className={sheet.rowCopy}><strong>{share.name}</strong>{share.email ? <small>{share.email}</small> : null}</span>
            <RoleChooser t={t} value={share.level} disabled={!manage} label={share.name}
              onPick={(level) => save(shares.map((item) => (item.user_id === share.user_id ? { ...item, level } : item)))} />
            {owner ? (
              <button type="button" className={styles.small} onClick={() => handOver(share.user_id, share.name)} data-testid="agent-share-make-owner">
                {t("mrnoteWorkspace.agents.owner.transfer")}
              </button>
            ) : null}
            {manage ? (
              <button type="button" className={page.iconButton} aria-label={t("mrnoteWorkspace.agents.remove")} data-testid="agent-share-remove"
                onClick={() => save(shares.filter((item) => item.user_id !== share.user_id))}><X size={13} aria-hidden /></button>
            ) : null}
          </div>
        ))}
      </div>
      </OfficeDialogShell>
      <ConfirmDialog
        open={inviting !== null}
        title={t("mrnoteWorkspace.agents.share.reachTitle", { name: inviting?.name ?? "" })}
        body={<><p>{t("mrnoteWorkspace.agents.share.reachLead")}</p><ul data-testid="agent-share-reach">{reach.map((line) => <li key={line}>{line}</li>)}</ul></>}
        confirmLabel={t("mrnoteWorkspace.agents.share.reachConfirm")}
        onCancel={() => setInviting(null)}
        onConfirm={() => { const pending = inviting; setInviting(null); if (pending) save(pending.next); }}
      />
      <ConfirmDialog
        open={handing !== null}
        title={t("mrnoteWorkspace.agents.owner.transfer")}
        body={t("mrnoteWorkspace.agents.owner.confirm", { name: handing?.name ?? "" })}
        confirmLabel={t("mrnoteWorkspace.agents.owner.transfer")}
        onCancel={() => setHanding(null)}
        onConfirm={() => {
          const to = handing;
          setHanding(null);
          if (to) void transferAgentOwner(agent.id, to.user_id).then((next) => onTransferred?.(next)).catch(() => undefined);
        }}
      />
    </section>
  );
}
