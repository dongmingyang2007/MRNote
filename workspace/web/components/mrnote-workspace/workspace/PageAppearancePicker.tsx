"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useRef, useState, type DragEvent } from "react";
import { useTranslations } from "next-intl";

import { MenuSeparator, Popover } from "@/components/databases/ui";
import { ConceptArtwork } from "@/components/notebook/art/ConceptArtwork";
import { FileFormatArtwork, type FileFormatArtworkKind } from "@/components/notebook/PageTypeArtwork";
import { Trash2, Upload } from "@/components/office-ribbon/icons/houseIcons";
import { toast } from "@/hooks/use-toast";
import { uploadPageAttachment } from "@/lib/page-attachment-upload";
import {
  COVER_PICTURE_MAX_MB,
  ICON_PICTURE_MAX_MB,
  PAGE_PICTURE_TYPES,
  setPageCover,
  setPageIcon,
  usePageAppearance,
} from "@/lib/mrnote-workspace/workspace/page-appearance";
import { COVER_GALLERY, type GalleryCover } from "@/lib/mrnote-workspace/workspace/page-covers";

import { ICON_CONCEPTS, ICON_FILE_FORMATS, iconToken, type IconPicture } from "./PageIconGlyph";
import styles from "./PageAppearance.module.css";

type T = ReturnType<typeof useTranslations<"console-notebooks">>;
const A = "mrnoteWorkspace.workspace.appearance.";
// names that read the same in every language
const LITERAL_FORMATS: Partial<Record<FileFormatArtworkKind, string>> = { pdf: "PDF", csv: "CSV", html: "HTML", cad: "CAD", markdown: "Markdown" };

export function iconName(t: T, picture: IconPicture): string {
  if (picture.kind === "file") return LITERAL_FORMATS[picture.name] ?? t(`${A}file.${picture.name}` as never);
  return t(`${A}art.${picture.name}` as never);
}

export function coverName(t: T, cover: GalleryCover): string {
  const colour = t(`db.form.cover.${cover.colour}` as never);
  return cover.style === "lit" ? `${colour} · ${t(`${A}lit` as never)}` : colour;
}

type Mode = "icon" | "cover";
type Tab = "pictures" | "upload";

export default function PageAppearancePicker({
  pageId,
  mode,
  anchor,
  onClose,
}: {
  readonly pageId: string;
  readonly mode: Mode;
  readonly anchor: HTMLElement | DOMRect | { x: number; y: number };
  readonly onClose: () => void;
}) {
  const t = useTranslations("console-notebooks");
  const look = usePageAppearance(pageId);
  const [tab, setTab] = useState<Tab>("pictures");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const maxMb = mode === "icon" ? ICON_PICTURE_MAX_MB : COVER_PICTURE_MAX_MB;

  // the store shows the change at once (and puts the old look back if the server refuses): the picker closes at once,
  
  const apply = (change: () => Promise<void>, close = true) => {
    setProblem(null);
    void change().catch(() => toast({ title: t(`${A}failed` as never) }));
    if (close) onClose();
  };

  const chooseIcon = (picture: IconPicture) => apply(() => setPageIcon(pageId, iconToken(picture)));
  const chooseCover = (cover: GalleryCover) =>
    apply(() => setPageCover(pageId, { kind: "gallery", id: cover.id, position: look.cover?.kind === "gallery" ? look.cover.position : 50 }));
  const random = () => {
    const all: IconPicture[] = [
      ...ICON_CONCEPTS.map((name) => ({ kind: "concept" as const, name })),
      ...ICON_FILE_FORMATS.map((name) => ({ kind: "file" as const, name })),
    ].filter((picture) => iconToken(picture) !== look.icon);
    
    apply(() => setPageIcon(pageId, iconToken(all[Math.floor(Math.random() * all.length)])), false);
  };
  const remove = () => apply(() => (mode === "icon" ? setPageIcon(pageId, null) : setPageCover(pageId, null)));

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!(PAGE_PICTURE_TYPES as readonly string[]).includes(file.type)) {
      setProblem(t(`${A}notPicture` as never));
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      setProblem(t(`${A}tooLarge` as never, { size: String(maxMb) } as never));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const uploaded = await uploadPageAttachment(pageId, file, { title: file.name });
      if (mode === "icon") await setPageIcon(pageId, `attachment:${uploaded.attachment_id}`);
      else await setPageCover(pageId, { kind: "attachment", id: uploaded.attachment_id, position: 50 });
      onClose();
    } catch {
      setProblem(t(`${A}failed` as never));
    } finally {
      setBusy(false);
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files?.[0]);
  };

  const has = mode === "icon" ? Boolean(look.icon) : Boolean(look.cover);
  const label = t((mode === "icon" ? (has ? "db.form.changeIcon" : "db.form.addIcon") : has ? "db.form.changeCover" : "db.form.addCover") as never);

  return (
    <Popover anchor={anchor} onClose={onClose} width={mode === "icon" ? 352 : 336} label={label} testId={`page-${mode}-picker`}>
      <div className={styles.pickerHead}>
        <div className={styles.tabs} role="tablist" aria-label={label}>
          <button type="button" role="tab" aria-selected={tab === "pictures"} className={styles.tab} data-testid={`page-${mode}-tab-pictures`} onClick={() => setTab("pictures")}>
            {t(`${A}${mode === "icon" ? "tabIcons" : "tabGallery"}` as never)}
          </button>
          <button type="button" role="tab" aria-selected={tab === "upload"} className={styles.tab} data-testid={`page-${mode}-tab-upload`} onClick={() => setTab("upload")}>
            {t(`${A}tabUpload` as never)}
          </button>
        </div>
        <div className={styles.headActions}>
          {mode === "icon" ? (
            <button type="button" className={styles.textButton} data-testid="page-icon-random" onClick={random}>{t(`${A}random` as never)}</button>
          ) : null}
          {has ? (
            <button type="button" className={styles.textButton} data-danger="" data-testid={`page-${mode}-remove`} onClick={remove}>
              <Trash2 size={13} aria-hidden="true" />
              {t((mode === "icon" ? "db.form.removeIcon" : "db.form.removeCover") as never)}
            </button>
          ) : null}
        </div>
      </div>
      <MenuSeparator />
      {tab === "pictures" ? (
        mode === "icon" ? (
          <div className={styles.pictures}>
            <div className={styles.groupLabel}>{t(`${A}ideas` as never)}</div>
            <div className={styles.iconGrid} role="group" aria-label={t(`${A}ideas` as never)}>
              {ICON_CONCEPTS.map((name) => {
                const picture: IconPicture = { kind: "concept", name };
                const title = iconName(t, picture);
                return (
                  <button key={name} type="button" className={styles.iconChoice} aria-pressed={look.icon === iconToken(picture)} aria-label={title} title={title}
                    data-testid={`page-icon-art-${name}`} onClick={() => chooseIcon(picture)}>
                    <ConceptArtwork kind={name} className={styles.iconArt} />
                  </button>
                );
              })}
            </div>
            <div className={styles.groupLabel}>{t(`${A}files` as never)}</div>
            <div className={styles.iconGrid} role="group" aria-label={t(`${A}files` as never)}>
              {ICON_FILE_FORMATS.map((name) => {
                const picture: IconPicture = { kind: "file", name };
                const title = iconName(t, picture);
                return (
                  <button key={name} type="button" className={styles.iconChoice} aria-pressed={look.icon === iconToken(picture)} aria-label={title} title={title}
                    data-testid={`page-icon-file-${name}`} onClick={() => chooseIcon(picture)}>
                    <FileFormatArtwork format={name} className={styles.iconArt} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className={styles.pictures}>
            {(["lit", "flat"] as const).map((style) => (
              <div key={style}>
                <div className={styles.groupLabel}>{style === "lit" ? t(`${A}lit` as never) : t(`${A}flat` as never)}</div>
                <div className={styles.coverGrid} role="radiogroup" aria-label={style === "lit" ? t(`${A}lit` as never) : t(`${A}flat` as never)}>
                  {COVER_GALLERY.filter((cover) => cover.style === style).map((cover) => {
                    const title = coverName(t, cover);
                    return (
                      <button key={cover.id} type="button" role="radio" className={styles.coverChoice} style={{ backgroundImage: cover.background }}
                        aria-checked={look.cover?.kind === "gallery" && look.cover.id === cover.id} aria-label={title} title={title}
                        data-testid={`page-cover-${cover.id}`} onClick={() => chooseCover(cover)} />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div
          className={styles.drop}
          data-dragging={dragging || undefined}
          data-testid={`page-${mode}-drop`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <button type="button" className={styles.uploadButton} disabled={busy} data-testid={`page-${mode}-choose`} onClick={() => input.current?.click()}>
            <Upload size={14} aria-hidden="true" />
            {busy ? t(`${A}uploading` as never) : t(`${A}chooseImage` as never)}
          </button>
          <span className={styles.muted}>{t(`${A}dropHint` as never)}</span>
          <span className={styles.muted}>{t(`${A}${mode === "icon" ? "iconHint" : "coverHint"}` as never, { size: String(maxMb) } as never)}</span>
          <input
            ref={input}
            type="file"
            hidden
            accept={PAGE_PICTURE_TYPES.join(",")}
            data-testid={`page-${mode}-file`}
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </div>
      )}
      {problem ? (
        <div className={styles.problem} role="alert" data-testid={`page-${mode}-problem`}>{problem}</div>
      ) : null}
    </Popover>
  );
}
