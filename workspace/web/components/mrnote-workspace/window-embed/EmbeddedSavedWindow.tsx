"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { beyondNotebookAsker } from "@/lib/vibe-window/embed-share-confirm";

import type { WindowState } from "@/components/notebook/WindowManager";
import VibeWindow from "@/components/notebook/windows/VibeWindow";
import { allowEmbedPageGrantAgain, allowEmbedPageGrantBeyond, ensureEmbedPageGrant, resolveEmbedWindowInstance, type EmbedWindowAuthority } from "@/lib/vibe-window/embed-instance";
import { VIBE_ROLE_OWNER_INVITE_EVENT } from "@/lib/vibe-window/lifecycle-api";

/** Lost authority (sharing changed, epoch moved) is read again this many times before the embed gives up. */
const RERESOLVE_LIMIT = 2;

export function EmbeddedSavedWindow({
  notebookId,
  pageId,
  instance,
  onUnavailable,
  onAuthority,
  hostPageId = null,
}: {
  notebookId: string;
  pageId: string;
  instance: string;
  /** The document the embed is shown in (a page grant follows the block there). */
  hostPageId?: string | null;
  onUnavailable: () => void;
  onAuthority?: (authority: EmbedWindowAuthority) => void;
}) {
  const [authority, setAuthority] = useState<EmbedWindowAuthority | null>(null);
  const [round, setRound] = useState(0);
  const lost = useRef(0);
  const callbacks = useRef({ onUnavailable, onAuthority });
  useEffect(() => {
    callbacks.current = { onUnavailable, onAuthority };
  });
  useEffect(() => {
    const controller = new AbortController();
    let failures = 0;
    const attempt = (): void => {
      resolveEmbedWindowInstance(notebookId, pageId, instance, { signal: controller.signal })
        .then((value) => {
          if (controller.signal.aborted) return;
          if (!value) {
            callbacks.current.onUnavailable();
            return;
          }
          setAuthority(value);
          callbacks.current.onAuthority?.(value);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          // a transport failure: once more after a pause, then the notice
          failures += 1;
          if (failures > 1) callbacks.current.onUnavailable();
          else window.setTimeout(() => !controller.signal.aborted && attempt(), 1500);
        });
    };
    attempt();
    return () => controller.abort();
  }, [instance, notebookId, pageId, round]);
  // a block copied into this document: its readers get what an insertion here gives them (the owner only, once);
  
  const [beyond, setBeyond] = useState<string | null>(null);
  // the owner took this document's use back (the window's sharing settings): said on the block, with Allow again
  const [revoked, setRevoked] = useState(false);
  useEffect(() => {
    if (!authority || !hostPageId) return;
    const controller = new AbortController();
    void ensureEmbedPageGrant(authority, hostPageId, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (typeof result === "object") setBeyond(result.beyond);
      setRevoked(result === "revoked");
    });
    return () => controller.abort();
  }, [authority, hostPageId]);
  const item = useMemo<WindowState | null>(
    () =>
      authority
        ? {
            // a window's id is its instance's (VibeWindow checks binding.instanceId === window.id)
            id: authority.instanceId,
            type: "vibe_window",
            title: authority.title,
            x: 0,
            y: 0,
            width: 640,
            height: 400,
            zIndex: 0,
            minimized: false,
            maximized: false,
            meta: { notebookId, notebook_id: notebookId, pageId, pageType: "code" },
            collaboration: {
              descriptorId: authority.binding.descriptorId,
              authorityEpoch: authority.binding.authorityEpoch,
              adapterKey: authority.binding.adapterKey,
              instanceId: authority.binding.instanceId,
              hostScope: authority.binding.hostScope,
              resourceLocator: authority.binding.resourceLocator,
              resourceType: authority.binding.resourceType,
            },
          }
        : null,
    [authority, notebookId, pageId],
  );
  if (!authority || !item) return <div className="mr-window-embed-pending" aria-busy="true" data-testid="window-embed-pending" />;
  const { binding } = authority;
  return (
    <>
    <VibeWindow
      window={item}
      quietNotices
      collaborationPageId={pageId}
      collaborationBinding={binding}
      collaborationAccess={{ authorityEpoch: binding.authorityEpoch, canUse: binding.canUse, isOwner: binding.isOwner }}
      onInstanceAccessLost={() => {
        lost.current += 1;
        if (lost.current > RERESOLVE_LIMIT) {
          callbacks.current.onUnavailable();
          return;
        }
        setAuthority(null);
        setRound((value) => value + 1);
      }}
    />
    <OwnerInviteNote descriptorId={binding.descriptorId} />
    {revoked && hostPageId ? (
      <RevokedGrantBar
        onAllow={() => allowEmbedPageGrantAgain(authority, hostPageId).then((result) => {
          if (result === "granted") setRevoked(false);
          else if (typeof result === "object") { setRevoked(false); setBeyond(result.beyond); }
        })}
        onDismiss={() => setRevoked(false)}
      />
    ) : null}
    {beyond !== null && hostPageId ? (
      <BeyondNotebookBar
        title={beyond}
        onAllow={(confirm) => allowEmbedPageGrantBeyond(authority, hostPageId, confirm, beyond).then((done) => { if (done) setBeyond(null); })}
        onDismiss={() => setBeyond(null)}
      />
    ) : null}
    </>
  );
}






function RevokedGrantBar({ onAllow, onDismiss }: { onAllow: () => Promise<void>; onDismiss: () => void }) {
  const t = useTranslations("console-notebooks");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mr-window-embed-beyond" role="status" data-testid="window-embed-revoked">
      <span className="mr-window-embed-beyond__text">{t("mrnoteWorkspace.windowEmbed.revokedBar")}</span>
      <button
        type="button"
        className="mr-window-embed-beyond__allow"
        disabled={busy}
        data-testid="window-embed-revoked-allow"
        onClick={(event) => {
          event.stopPropagation();
          setBusy(true);
          void onAllow().finally(() => setBusy(false));
        }}
      >
        {t("mrnoteWorkspace.windowEmbed.revokedAllow")}
      </button>
      <button type="button" className="mr-window-embed-beyond__close" aria-label={t("mrnoteWorkspace.windowEmbed.beyond.keep")} title={t("mrnoteWorkspace.windowEmbed.beyond.keep")} onClick={(event) => { event.stopPropagation(); onDismiss(); }}>
        ×
      </button>
    </div>
  );
}






function BeyondNotebookBar({ title, onAllow, onDismiss }: { title: string; onAllow: (confirm: (documentTitle: string) => Promise<boolean>) => Promise<void>; onDismiss: () => void }) {
  const t = useTranslations("console-notebooks");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mr-window-embed-beyond" role="status" data-testid="window-embed-beyond">
      <span className="mr-window-embed-beyond__text">{t("mrnoteWorkspace.windowEmbed.beyondBar")}</span>
      <button
        type="button"
        className="mr-window-embed-beyond__allow"
        disabled={busy}
        data-testid="window-embed-beyond-allow"
        onClick={(event) => {
          event.stopPropagation();
          setBusy(true);
          void onAllow(beyondNotebookAsker({ translate: (key, values) => t(key, values) })).finally(() => setBusy(false));
        }}
      >
        {t("mrnoteWorkspace.windowEmbed.beyond.allow")}
      </button>
      <button type="button" className="mr-window-embed-beyond__close" aria-label={t("mrnoteWorkspace.windowEmbed.beyond.keep")} title={t("mrnoteWorkspace.windowEmbed.beyond.keep")} onClick={(event) => { event.stopPropagation(); onDismiss(); }}>
        ×
      </button>
    </div>
  );
}






function OwnerInviteNote({ descriptorId }: { descriptorId: string }) {
  const t = useTranslations("console-notebooks");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const listener = (event: Event) => {
      if ((event as CustomEvent<{ descriptorId?: string }>).detail?.descriptorId === descriptorId) setShown(true);
    };
    window.addEventListener(VIBE_ROLE_OWNER_INVITE_EVENT, listener);
    return () => window.removeEventListener(VIBE_ROLE_OWNER_INVITE_EVENT, listener);
  }, [descriptorId]);
  if (!shown) return null;
  return (
    <p className="mr-window-embed-note" role="status" data-testid="window-embed-owner-invite">
      <span>{t("mrnoteWorkspace.windowEmbed.roleOwnerInvite")}</span>
      <button type="button" className="mr-window-embed-note__close" aria-label={t("mrnoteWorkspace.windowEmbed.dismiss")}
        onClick={() => setShown(false)}>×</button>
    </p>
  );
}
