"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import WindowNotice from "@/components/notebook/WindowNotice";
import { apiPost, ApiRequestError } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import type { WindowAiRequest } from "@/lib/vibe-window/capability-bridge";

export type AiConsentDecision = "once" | "always" | "deny";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_SIDE = 2048;

class WindowAiRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function dataUrlBytes(url: string): number {
  const comma = url.indexOf(",");
  return Math.floor(((url.length - comma - 1) * 3) / 4);
}

/** A picture as a JPEG of at most 2 MB (longest side 2048 px, quality lowered until it fits). */
export async function windowAiJpeg(dataUrl: string): Promise<string> {
  if (dataUrl.startsWith("data:image/jpeg;base64,") && dataUrlBytes(dataUrl) <= MAX_IMAGE_BYTES) return dataUrl;
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
  canvas.height = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new WindowAiRefused("ai_image_invalid");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.86, 0.72, 0.58, 0.44]) {
    const jpeg = canvas.toDataURL("image/jpeg", quality);
    if (dataUrlBytes(jpeg) <= MAX_IMAGE_BYTES) return jpeg;
  }
  throw new WindowAiRefused("ai_image_too_large");
}

interface Question {
  readonly resolve: (decision: AiConsentDecision) => void;
}

export function useWindowAi(pageId: string, windowTitle: string): {
  readonly windowAi?: (request: WindowAiRequest) => Promise<unknown>;
  readonly notice: ReactNode;
} {
  const [asking, setAsking] = useState(false);
  const open = useRef<Question[]>([]);
  const ask = useCallback(
    () =>
      new Promise<AiConsentDecision>((resolve) => {
        open.current.push({ resolve });
        setAsking(true);
      }),
    [],
  );
  const answer = useCallback((decision: AiConsentDecision) => {
    // one answer serves every call waiting on it
    const waiting = open.current.splice(0);
    setAsking(false);
    for (const question of waiting) question.resolve(decision);
  }, []);
  useEffect(
    () => () => {
      for (const question of open.current.splice(0)) question.resolve("deny");
    },
    [],
  );
  const windowAi = useMemo(() => {
    if (!MRNOTE_WORKSPACE_ENABLED || !pageId || pageId.startsWith("preview:")) return undefined;
    const base = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}`;
    return async (request: WindowAiRequest): Promise<unknown> => {
      const body: Record<string, unknown> = { prompt: request.prompt, system: request.system ?? "", json: request.json === true };
      if (request.image) body.image = await windowAiJpeg(request.image);
      try {
        return await apiPost(`${base}/ai`, body);
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.code !== "ai_consent_required") throw error;
      }
      const decision = await ask();
      if (decision === "deny") throw new WindowAiRefused("ai_denied");
      if (decision === "always") await apiPost(`${base}/consents`, { capability: "ai" });
      return apiPost(`${base}/ai`, decision === "once" ? { ...body, once: true } : body);
    };
  }, [pageId, ask]);
  const notice = asking ? <WindowAiConsentNotice windowTitle={windowTitle} onAnswer={answer} /> : null;
  return { windowAi, notice };
}

export function WindowAiConsentNotice({ windowTitle, onAnswer }: { readonly windowTitle: string; readonly onAnswer: (decision: AiConsentDecision) => void }) {
  const t = useTranslations("console-notebooks");
  return (
    <WindowNotice title={t("mrnoteWorkspace.workspace.vibeAiTitle")} scopeKey="ai" testId="vibe-ai-consent">
      <div role="alertdialog" aria-live="assertive" style={BOX_STYLE} data-testid="vibe-ai-question">
        <strong>{t("mrnoteWorkspace.workspace.vibeAiAsk", { title: windowTitle })}</strong>
        <span>{t("mrnoteWorkspace.workspace.vibeAiWarn")}</span>
        <div style={ROW_STYLE}>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-ai-once" onClick={() => onAnswer("once")}>
            {t("vibeWindow.webHostOnce")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-ai-always" onClick={() => onAnswer("always")}>
            {t("vibeWindow.webHostAlways")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-ai-deny" onClick={() => onAnswer("deny")}>
            {t("vibeWindow.webHostDeny")}
          </button>
        </div>
      </div>
    </WindowNotice>
  );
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
