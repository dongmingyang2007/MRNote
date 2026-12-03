"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useState } from "react";
import { FileText, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Reveal } from "@/components/notebook/agent-v2/motion/Reveal";
import { CollaborationWindowDescriptorClient } from "@/lib/collaboration-windows/descriptor-client";
import { pageGrantIsActive, type CollaborationWindowEmbedPageGrants, type CollaborationWindowPageGrant } from "@/lib/collaboration-windows/sharing-policy";

import styles from "./WindowEmbedPageGrants.module.css";

type PageGrantClient = Pick<CollaborationWindowDescriptorClient, "readEmbedPageGrants" | "revokePageGrant">;

let shared: PageGrantClient | null = null;
const defaultClient = (): PageGrantClient => (shared ??= new CollaborationWindowDescriptorClient());

interface Row {
  readonly key: string;
  readonly embed: CollaborationWindowEmbedPageGrants;
  readonly grant: CollaborationWindowPageGrant;
}

export function WindowEmbedPageGrants({
  descriptorId,
  authorityEpoch,
  disabled = false,
  client,
  onChanged,
}: {
  /** The window whose sharing sheet this is (the owner's). */
  descriptorId: string;
  authorityEpoch: number;
  disabled?: boolean;
  client?: PageGrantClient;
  /** After a revoke (an instance moved to a new authority epoch). */
  onChanged?: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const k = (key: string, values?: Record<string, string>) => t(`mrnoteWorkspace.windowEmbed.pageGrants.${key}`, values);
  const used = client ?? defaultClient();
  const [rows, setRows] = useState<readonly Row[] | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    used.readEmbedPageGrants(descriptorId, authorityEpoch, { signal: controller.signal })
      .then((embeds) => {
        if (controller.signal.aborted) return;
        // (a grant its owner took back is listed by the server with its revoked_at: it reaches no one, and is not shown)
        setRows(embeds.flatMap((embed) => embed.pageGrants.filter(pageGrantIsActive).map((grant) => ({ key: `${embed.descriptorId}:${grant.pageId}`, embed, grant }))));
        setGone(new Set());
      })
      // a stale epoch or a moment's failure: the list keeps what it showed; nothing is claimed
      .catch(() => undefined);
    return () => controller.abort();
  }, [authorityEpoch, descriptorId, round, used]);

  const revoke = useCallback(async (row: Row) => {
    if (busy) return;
    setBusy(row.key);
    setFailed(false);
    try {
      await used.revokePageGrant(row.embed.descriptorId, row.grant.pageId, row.embed.authorityEpoch);
      // the row folds away first; the list is read again after (the instance's epoch moved)
      setGone((before) => new Set([...before, row.key]));
      window.setTimeout(() => setRound((value) => value + 1), 420);
      onChanged?.();
    } catch {
      setFailed(true);
      setRound((value) => value + 1);
    } finally {
      setBusy(null);
    }
  }, [busy, onChanged, used]);

  return (
    <Reveal show={Boolean(rows && rows.length)}>
      <section className={styles.group} aria-label={k("title")} data-testid="window-embed-page-grants">
        <h4 className={styles.label}>{k("title")}</h4>
        <p className={styles.hint}>{k("hint")}</p>
        <ul className={styles.list}>
          {(rows ?? []).map((row) => {
            const { grant } = row;
            const named = grant.notebookId !== null;
            const title = named ? grant.title.trim() || k("untitled") : k("unreadable");
            const label = named ? k("entry", { title }) : title;
            return (
              <li key={row.key}>
                <Reveal show={!gone.has(row.key)}>
                  <div className={styles.row} data-testid="window-embed-page-grant" data-page-id={grant.pageId}
                    data-present={grant.embedPresent ? "true" : "false"}>
                    <span className={styles.icon} aria-hidden><FileText size={15} /></span>
                    <span className={styles.text}>
                      <span className={styles.title} title={label}>{label}</span>
                      {!grant.embedPresent ? <small className={styles.note}>{k("removed")}</small> : null}
                    </span>
                    <button type="button" className={styles.revoke} disabled={disabled || busy !== null}
                      aria-label={k("revokeNamed", { title })} data-testid="window-embed-page-grant-revoke"
                      onClick={() => void revoke(row)}>
                      {busy === row.key ? <span className={styles.spinner} aria-hidden /> : <X size={13} aria-hidden />}
                      <span>{k("revoke")}</span>
                    </button>
                  </div>
                </Reveal>
              </li>
            );
          })}
        </ul>
        <Reveal show={failed}>
          <p className={styles.error} role="alert">{k("failed")}</p>
        </Reveal>
      </section>
    </Reveal>
  );
}
