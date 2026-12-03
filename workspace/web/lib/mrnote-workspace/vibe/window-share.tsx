"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import WindowNotice from "@/components/notebook/WindowNotice";
import { apiPost, ApiRequestError } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { CONNECTOR_PROVIDER_NAMES } from "@/lib/mrnote-workspace/vibe/window-connectors";

type Decision = "once" | "always" | "deny";
export type WindowPost = <T>(url: string, body: Record<string, unknown>) => Promise<T>;

export class WindowShareRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

interface Question {
  readonly providers: readonly string[];
  readonly resolve: (decision: Decision) => void;
}

export function useWindowShareConsent(pageId: string, windowTitle: string): {
  /** apiPost for the window's shared writes: asks the person when the API says the window read their accounts */
  readonly sharePost: WindowPost;
  readonly notice: ReactNode;
} {
  const [question, setQuestion] = useState<Question | null>(null);
  const waiting = useRef<Question | null>(null);
  const denied = useRef(false);
  const ask = useCallback(
    (providers: readonly string[]) =>
      new Promise<Decision>((resolve) => {
        if (waiting.current) return resolve("deny");
        const next = { providers, resolve };
        waiting.current = next;
        setQuestion(next);
      }),
    [],
  );
  const answer = useCallback((decision: Decision) => {
    const open = waiting.current;
    waiting.current = null;
    setQuestion(null);
    open?.resolve(decision);
  }, []);
  useEffect(() => () => waiting.current?.resolve("deny"), []);

  const sharePost = useMemo<WindowPost>(() => {
    const consents = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/consents`;
    return async <T,>(url: string, body: Record<string, unknown>): Promise<T> => {
      let providers: string[] = [];
      try {
        return await apiPost<T>(url, body);
      } catch (error) {
        if (!MRNOTE_WORKSPACE_ENABLED || !(error instanceof ApiRequestError) || error.code !== "share_consent_required") throw error;
        const named = error.details?.providers;
        providers = Array.isArray(named) ? named.filter((p): p is string => typeof p === "string") : [];
      }
      if (denied.current) throw new WindowShareRefused("share_denied");
      const decision = await ask(providers);
      if (decision === "deny") {
        denied.current = true;
        throw new WindowShareRefused("share_denied");
      }
      if (decision === "always") {
        await Promise.all(providers.map((provider) => apiPost(consents, { capability: `share:${provider}` })));
        return apiPost<T>(url, body);
      }
      return apiPost<T>(url, { ...body, share_once: true });
    };
  }, [pageId, ask]);

  const t = useTranslations("console-notebooks");
  const notice = question ? (
    <WindowNotice title={t("mrnoteWorkspace.workspace.vibeShareTitle")} scopeKey="share" testId="vibe-share-consent">
      <div role="alertdialog" aria-live="assertive" style={BOX_STYLE} data-testid="vibe-share-question">
        <strong>
          {t("mrnoteWorkspace.workspace.vibeShareAsk", {
            title: windowTitle,
            providers: question.providers.map((provider) => CONNECTOR_PROVIDER_NAMES[provider] ?? provider).join(", "),
          })}
        </strong>
        <div style={ROW_STYLE}>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-share-once" onClick={() => answer("once")}>
            {t("vibeWindow.webHostOnce")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-share-always" onClick={() => answer("always")}>
            {t("vibeWindow.webHostAlways")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-share-deny" onClick={() => answer("deny")}>
            {t("vibeWindow.webHostDeny")}
          </button>
        </div>
      </div>
    </WindowNotice>
  ) : null;
  return { sharePost, notice };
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
