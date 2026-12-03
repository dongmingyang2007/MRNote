"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { apiPost, isApiRequestError } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { windowLocatorBody, type WindowInstanceLocator } from "@/lib/mrnote-workspace/vibe/window-storage";
import { useWindowShareConsent, WindowShareRefused, type WindowPost } from "@/lib/mrnote-workspace/vibe/window-share";

export type WindowDataCopyDirection = "to_shared" | "to_personal";
interface CopyPreview {
  readonly count: number;
  readonly names: readonly string[];
  readonly clashes: number;
  readonly clash_names: readonly string[];
  readonly writes: number;
  readonly fits: boolean;
}
interface CopyAnswer extends CopyPreview {
  readonly copied: number;
  readonly undo: unknown;
}
export const WINDOW_DATA_UNDO_MS = 30_000;

export function windowDataCopy(pageId: string, instance: WindowInstanceLocator, body: Record<string, unknown>,
  post: WindowPost = apiPost) {
  return post<Record<string, unknown>>(`/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/data-copy`,
    { ...body, window: windowLocatorBody(instance) });
}

const shownNames = (names: readonly string[], count: number) => names.join(", ") + (count > names.length ? ", …" : "");

export function WindowDataCopyRows({ pageId, instance, windowTitle = "", canBringToShared, canKeepCopy, buttonClassName, hintClassName, disabled }: {
  pageId: string;
  /** the window's title, named when the person is asked about sharing what it read from their accounts */
  windowTitle?: string;
  instance: WindowInstanceLocator;

  canBringToShared: boolean;
  /** the person may read the instance's shared data */
  canKeepCopy: boolean;
  buttonClassName?: string;
  hintClassName?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("console-notebooks");
  const k = (key: string, values?: Record<string, string | number>) => t(`mrnoteWorkspace.workspace.vibeCopy.${key}`, values);
  const [preview, setPreview] = useState<{ direction: WindowDataCopyDirection; value: CopyPreview } | null>(null);
  const [conflict, setConflict] = useState<"keep" | "overwrite">("keep");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // bringing data to the shared from a window that read the person's accounts asks them first, with the window's
  // own question (window-share.tsx): allowed, the copy is sent again; refused, nothing is copied and it says why
  const { sharePost, notice } = useWindowShareConsent(pageId, windowTitle);

  const ask = async (direction: WindowDataCopyDirection) => {
    setBusy(true);
    setNote(null);
    try {
      const value = await windowDataCopy(pageId, instance, { action: "preview", direction }) as unknown as CopyPreview;
      if (!value.count) setNote(k("nothing"));
      else if (!value.fits) setNote(k("tooBig"));
      else { setConflict("keep"); setPreview({ direction, value }); }
    } catch {
      setNote(k("failed"));
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const answer = await windowDataCopy(pageId, instance, { action: "copy", direction: preview.direction, conflict }, sharePost) as unknown as CopyAnswer;
      setPreview(null);
      const undo = answer.undo;
      const shown = toast({
        title: k("done", { count: answer.copied }),
        duration: WINDOW_DATA_UNDO_MS,
        action: undo ? (
          <ToastAction altText={k("undo")} data-testid="vibe-copy-undo" onClick={() => {
            shown.dismiss();
            void windowDataCopy(pageId, instance, { action: "undo", undo }, sharePost)
              .then((result) => toast({ title: k("undone", { count: Number(result.changed_since) || 0 }) }))
              .catch(() => toast({ title: k("failed"), variant: "destructive" }));
          }}>{k("undo")}</ToastAction>
        ) : undefined,
      });
    } catch (error) {
      setPreview(null);
      setNote(error instanceof WindowShareRefused ? k("shareDenied")
        : isApiRequestError(error) && error.code === "storage_full" ? k("tooBig") : k("failed"));
    } finally {
      setBusy(false);
    }
  };

  if (!canBringToShared && !canKeepCopy) return null;
  return (
    <div data-testid="vibe-copy-rows">
      {canBringToShared ? (
        <button type="button" className={buttonClassName} disabled={disabled || busy || Boolean(preview)}
          data-testid="vibe-copy-to-shared" onClick={() => void ask("to_shared")}>{k("toShared")}</button>
      ) : null}
      {canKeepCopy ? (
        <button type="button" className={buttonClassName} disabled={disabled || busy || Boolean(preview)}
          data-testid="vibe-copy-to-personal" onClick={() => void ask("to_personal")}>{k("toPersonal")}</button>
      ) : null}
      {preview ? (
        <div role="group" aria-label={k(preview.direction === "to_shared" ? "toShared" : "toPersonal")} data-testid="vibe-copy-preview">
          <p className={hintClassName}>{k("summary", { count: preview.value.count, names: shownNames(preview.value.names, preview.value.count) })}</p>
          {preview.value.clashes ? (
            <>
              <p className={hintClassName}>{k("clashes", { count: preview.value.clashes, names: shownNames(preview.value.clash_names, preview.value.clashes) })}</p>
              <div role="radiogroup">
                {(["keep", "overwrite"] as const).map((choice) => (
                  <label key={choice}>
                    <input type="radio" name="vibe-copy-conflict" checked={conflict === choice} data-testid={`vibe-copy-${choice}`}
                      onChange={() => setConflict(choice)} />
                    {k(choice)}
                  </label>
                ))}
              </div>
            </>
          ) : null}
          <button type="button" className={buttonClassName} disabled={busy} data-testid="vibe-copy-cancel" onClick={() => setPreview(null)}>{k("cancel")}</button>
          <button type="button" className={buttonClassName} disabled={busy} data-testid="vibe-copy-confirm" onClick={() => void run()}>{k("copy")}</button>
        </div>
      ) : null}
      {note ? <p className={hintClassName} role="status" data-testid="vibe-copy-note">{note}</p> : null}
      {notice}
    </div>
  );
}
