"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import WindowNotice from "@/components/notebook/WindowNotice";
import { apiDelete, apiFetchRaw, apiGet } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { uploadPageAttachment } from "@/lib/page-attachment-upload";
import { avatarFromWire, avatarInitials, type UserAvatarWire } from "@/lib/user-avatar";

export const WINDOW_FILE_PREFIX = "window-file:";
export const MAX_WINDOW_FILES = 100;
export const MAX_WINDOW_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_WINDOW_LIBRARY_BYTES = 200 * 1024 * 1024;
const MAX_AVATAR_BYTES = 256 * 1024;

export type WindowFilesRequest = {
  readonly op: "list" | "put" | "get" | "remove" | "save";
  readonly id?: string;
  readonly name?: string;
  readonly type?: string;
  readonly data?: unknown;
};
export type WindowFileEntry = { readonly id: string; readonly name: string; readonly type: string; readonly size: number; readonly created_at: string | null };

export class WindowFilesRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** A file name a download or a library may carry: no path, no control characters, at most 120 characters. */
export function windowFileName(raw: unknown): string {
  const name = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120);
  return name || "file";
}

/** What the window handed over, as bytes: a string (UTF-8), an ArrayBuffer, a typed array or a Blob. */
export async function windowFileBytes(data: unknown): Promise<Blob> {
  if (typeof data === "string") return new Blob([data]);
  if (data instanceof Blob) return data;
  if (data instanceof ArrayBuffer) return new Blob([data]);
  if (ArrayBuffer.isView(data)) return new Blob([new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()]);
  throw new WindowFilesRefused("files_data_invalid");
}

function mediaType(raw: unknown): string {
  const type = String(raw ?? "").trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type) && type.length <= 100 ? type : "application/octet-stream";
}

interface SaveQuestion {
  readonly name: string;
  readonly size: number;
  readonly resolve: (yes: boolean) => void;
}

/** Hand a Blob to the person as a download (the host's own document: an object URL and a link). */
export function downloadWindowFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function useWindowFiles(pageId: string, windowTitle: string): {
  readonly windowFiles?: (request: WindowFilesRequest) => Promise<unknown>;
  readonly windowViewer?: () => Promise<unknown>;
  readonly notice: ReactNode;
} {
  const [question, setQuestion] = useState<SaveQuestion | null>(null);
  const waiting = useRef<SaveQuestion | null>(null);
  const askSave = useCallback(
    (name: string, size: number) =>
      new Promise<boolean>((resolve) => {
        // one question at a time: a window that asks again while asked is refused
        if (waiting.current) return resolve(false);
        const next = { name, size, resolve };
        waiting.current = next;
        setQuestion(next);
      }),
    [],
  );
  const answer = useCallback((yes: boolean) => {
    const open = waiting.current;
    waiting.current = null;
    setQuestion(null);
    open?.resolve(yes);
  }, []);
  useEffect(() => () => waiting.current?.resolve(false), []);

  const live = MRNOTE_WORKSPACE_ENABLED && !!pageId && !pageId.startsWith("preview:");
  const windowFiles = useMemo(() => {
    if (!live) return undefined;
    const base = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/files`;
    const library = async (): Promise<{ files: WindowFileEntry[]; bytes: number }> => apiGet(base);
    const inLibrary = async (id: unknown): Promise<WindowFileEntry> => {
      const found = (await library()).files.find((file) => file.id === id);
      if (!found) throw new WindowFilesRefused("files_not_found");
      return found;
    };
    return async (request: WindowFilesRequest): Promise<unknown> => {
      switch (request.op) {
        case "list":
          return (await library()).files;
        case "put": {
          const blob = await windowFileBytes(request.data);
          if (blob.size > MAX_WINDOW_FILE_BYTES) throw new WindowFilesRefused("files_too_large");
          const current = await library();
          if (current.files.length >= MAX_WINDOW_FILES) throw new WindowFilesRefused("files_library_full");
          if (current.bytes + blob.size > MAX_WINDOW_LIBRARY_BYTES) throw new WindowFilesRefused("files_library_full");
          const name = windowFileName(request.name);
          const file = new File([blob], name, { type: mediaType(request.type ?? blob.type) });
          const uploaded = await uploadPageAttachment(pageId, file, { title: `${WINDOW_FILE_PREFIX}${name}` });
          return { id: String(uploaded.attachment_id), name, type: file.type, size: blob.size };
        }
        case "get": {
          const entry = await inLibrary(request.id);
          const response = await apiFetchRaw(`/api/v1/attachments/${encodeURIComponent(entry.id)}/download`);
          if (!response.ok) throw new WindowFilesRefused("files_read_failed");
          return { ...entry, data: await response.arrayBuffer() };
        }
        case "remove": {
          const entry = await inLibrary(request.id);
          await apiDelete(`/api/v1/pages/${encodeURIComponent(pageId)}/attachments/${encodeURIComponent(entry.id)}`);
          return { removed: entry.id };
        }
        case "save": {
          const blob = await windowFileBytes(request.data);
          if (blob.size > MAX_WINDOW_FILE_BYTES * 4) throw new WindowFilesRefused("files_too_large");
          const name = windowFileName(request.name);
          if (!(await askSave(name, blob.size))) throw new WindowFilesRefused("files_save_declined");
          downloadWindowFile(new Blob([blob], { type: mediaType(request.type ?? blob.type) }), name);
          return { saved: name };
        }
        default:
          throw new WindowFilesRefused("files_request_invalid");
      }
    };
  }, [live, pageId, askSave]);

  const viewerCache = useRef<Promise<unknown> | null>(null);
  const windowViewer = useMemo(() => {
    if (!live) return undefined;
    return () => {
      viewerCache.current ??= (async () => {
        const me = await apiGet<{ id: string; display_name?: string | null } & UserAvatarWire>("/api/v1/auth/me");
        const name = (me.display_name || "").trim().slice(0, 80);
        const source = avatarFromWire(me, "small");
        let avatar: string | null = null;
        if (source?.url) {
          try {
            const response = await fetch(source.url, { credentials: "include" });
            const blob = response.ok ? await response.blob() : null;
            if (blob && blob.size <= MAX_AVATAR_BYTES && blob.type.startsWith("image/")) {
              avatar = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
              });
            }
          } catch {
            avatar = null;
          }
        }
        return { id: String(me.id), name, initials: avatarInitials(name), avatar };
      })().catch((error) => {
        viewerCache.current = null;
        throw error;
      });
      return viewerCache.current;
    };
  }, [live]);

  const t = useTranslations("console-notebooks");
  const notice = question ? (
    <WindowNotice title={t("mrnoteWorkspace.workspace.vibeSaveTitle")} scopeKey="save" testId="vibe-save-consent">
      <div role="alertdialog" aria-live="assertive" style={BOX_STYLE} data-testid="vibe-save-question">
        <strong>{t("mrnoteWorkspace.workspace.vibeSaveAsk", { title: windowTitle, name: question.name, size: sizeLabel(question.size) })}</strong>
        <div style={ROW_STYLE}>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-save-yes" onClick={() => answer(true)}>
            {t("mrnoteWorkspace.workspace.vibeSaveYes")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-save-no" onClick={() => answer(false)}>
            {t("mrnoteWorkspace.workspace.vibeSaveNo")}
          </button>
        </div>
      </div>
    </WindowNotice>
  ) : null;
  return { windowFiles, windowViewer, notice };
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const BOX_STYLE: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" };
const ROW_STYLE: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };
const BUTTON_STYLE: CSSProperties = {
  border: "1px solid var(--console-border, #d4d4d8)",
  borderRadius: 6,
  background: "var(--console-surface, #fff)",
  color: "inherit",
  font: "inherit",
  padding: "4px 10px",
  cursor: "pointer",
};
