"use client";

import { useEffect, useRef } from "react";
import { useLocale, useMessages, useTimeZone, useTranslations } from "next-intl";

import "@/components/console/editor/native-document/object-graph/objectGraph.css";
import { copyObjectReference, objectTransferPayload } from "@/lib/workspace-objects/references";
import { parseObjectAddress } from "@/lib/workspace-objects/address";
import { EmbeddedObjectBox, knownTitle, reveal, type EmbedContainer, type MrRuntime } from "@/lib/workspace-objects/embed-host";
import { canvasCoveredBottom, canvasCoveredTop } from "@/lib/canvas-covered-edge";
import { watchCardVersion } from "@/lib/mrnote-workspace/whiteboard/card-versions";
import { objectIconSvg } from "@/components/console/editor/native-document/object-graph/objectIcons";
import type { BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import type { BoardStore } from "@/lib/mrnote-workspace/whiteboard/store";

export function editedInCard(address: ReturnType<typeof parseObjectAddress>): boolean {
  const kind = address?.anchor?.kind;
  return kind === "database.view" || kind === "database.record" || kind === "document.block";
}

/** Mounted boxes by card id: the layer activates a selected card on Enter. */
export const cardBoxes = new Map<string, EmbeddedObjectBox>();

export { CARD_VERSION_CHECK_MS } from "@/lib/mrnote-workspace/whiteboard/card-versions";

/** A card's width in world units when its object states no size (a page, a paragraph). */
export const CARD_DEFAULT_WIDTH = 480;
/** The longest side a card is given when it is placed (it may be resized after). */
export const CARD_MAX_SIDE = 960;

/** What a card needs of its store: the board's (an object card), or a sub-page card's own (PageCards). */
export type BoardCardStore = Pick<BoardStore, "editable" | "perform" | "performQuiet">;

export function BoardCard({ store, element, notebookId }: { store: BoardCardStore; element: BoardElement; notebookId: string }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const messages = useMessages();
  const timeZone = useTimeZone();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef(element);
  const intl = useRef({ locale, messages, timeZone, t });
  useEffect(() => {
    latest.current = element;
    intl.current = { locale, messages, timeZone, t };
  });
  const address = String(element.data.address ?? "");

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !address) return undefined;
    const runtime: MrRuntime = {
      translate: (key, values) => intl.current.t(key, values),
      hostAddress: () => null,
      theme: () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
      revealMode: () => "canvas",
      pageContext: () => ({
        notebookId,
        // the notebook's workspace scope is found as a window finds it (ObjectMountScope)
        workspaceId: null,
        intl: { locale: intl.current.locale, messages: intl.current.messages, timeZone: intl.current.timeZone },
      }),
    };
    const container: EmbedContainer = {
      document: host.ownerDocument,
      mode: "coedit",
      runtime,
      attrs: () => {
        const own = (latest.current.data.box ?? null) as { w?: number; h?: number } | null;
        return { address, kind: "", width: Number(own?.w) || 0, height: Number(own?.h) || 0, title: "", snapshot: "", sourceVersion: "" };
      },
      editable: () => store.editable,

      locked: () => latest.current.data.locked === true,
      contextElement: () => host,

      // canvas's right part, below its top bar. The shell is the canvas's fixed frame (positioned, not scrolled):
      // the panel stays put while the board pans or zooms under it.
      sidePanelContainer: () => host.closest<HTMLElement>(".wm-canvas-shell"),
      sidePanelInsetTop: () => canvasCoveredTop(host.closest(".wm-canvas-shell")?.querySelector("[data-testid='notebook-canvas-viewport']")),
      // ...and above the canvas's creating dock at its foot
      sidePanelInsetBottom: () => canvasCoveredBottom(host.closest(".wm-canvas-shell")?.querySelector("[data-testid='notebook-canvas-viewport']")),
      writeCache: (attrs) => {
        // only the object's own size is the card's to keep
        const width = Number(attrs.width);
        const height = Number(attrs.height);
        if (!(width >= 16 && height >= 16)) return;
        const current = latest.current;
        const own = (current.data.box ?? null) as { w?: number; h?: number } | null;
        if (own && Math.abs(Number(own.w) - width) < 2 && Math.abs(Number(own.h) - height) < 2) return;
        store.performQuiet([{ op: "patch", id: current.id, set: { data: { box: { w: width, h: height } } } }]);
      },
      sizing: "fill",
      menuItems: () => {
        const parsed = parseObjectAddress(address);
        if (!parsed) return [];
        const t = intl.current.t;
        return [
          // a layout object: beside, in the canvas's side panel (a database view or a synced block is edited in the card)
          ...(editedInCard(parsed)
            ? []
            : [{ id: "edit-aside", label: t("mrnoteWorkspace.object.editInSidePanel"), icon: objectIconSvg("coedit"), run: () => void cardBoxes.get(latest.current.id)?.editAside() }]),
          { id: "open", label: t("mrnoteWorkspace.object.openInNewWindow"), icon: objectIconSvg("open"), run: () => void reveal(parsed, runtime, null) },
          ...(store.editable
            ? [
                {
                  id: "lock",
                  label: t("mrnoteWorkspace.object.lockReadOnly"),
                  icon: objectIconSvg("lock"),
                  checked: latest.current.data.locked === true,
                  toggle: true,
                  separatorBefore: true,
                  run: () => store.perform([{ op: "patch", id: latest.current.id, set: { data: { locked: latest.current.data.locked !== true } } }]),
                },
              ]
            : []),
          {
            id: "copy",
            label: t("mrnoteWorkspace.object.copyLink"),
            icon: objectIconSvg("link"),
            separatorBefore: true,
            run: () => void copyObjectReference(objectTransferPayload(parsed, { title: knownTitle(parsed) })),
          },
          ...(store.editable
            ? [{ id: "remove", label: t("mrnoteWorkspace.whiteboard.removeCard"), icon: objectIconSvg("missing"), danger: true, separatorBefore: true, run: () => store.perform([{ op: "delete", id: latest.current.id }]) }]
            : []),
        ];
      },
    };
    const embedded = new EmbeddedObjectBox(container);
    embedded.dom.classList.add("wb-card__object");
    host.append(embedded.dom);
    cardBoxes.set(latest.current.id, embedded);
    const id = latest.current.id;
    // a save the page events do not announce to this person (their own, elsewhere): by the object's version
    let visible = typeof IntersectionObserver === "undefined";
    const sight = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((entries) => (visible = entries.some((entry) => entry.isIntersecting))) : null;
    sight?.observe(host);
    const unwatch = watchCardVersion({ address, inSight: () => visible, changed: () => embedded.load(true) });
    return () => {
      unwatch();
      sight?.disconnect();
      if (cardBoxes.get(id) === embedded) cardBoxes.delete(id);
      embedded.destroy();
      embedded.dom.remove();
    };
    // one host per card and address: moving, resizing or re-rendering the card never remounts it
  }, [address, notebookId, store]);

  // locked or unlocked (here or by someone else): the card's setting only -- nothing is mounted again
  const locked = element.data.locked === true;
  useEffect(() => {
    cardBoxes.get(element.id)?.lockChanged();
  }, [locked, element.id]);

  // the object's own size changed (learned, or someone else's write): the box follows
  const boxKey = JSON.stringify(element.data.box ?? null);
  useEffect(() => {
    cardBoxes.get(element.id)?.applySize();
  }, [boxKey, element.id]);

  return <div ref={hostRef} className="wb-card" data-testid="whiteboard-card" />;
}
