"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import WindowNotice from "@/components/notebook/WindowNotice";
import { apiGet, apiPost, ApiRequestError } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";

export type WindowConnectorsRequest = { readonly op: "list" | "read"; readonly tool?: string; readonly args?: Record<string, unknown> };
type Decision = "once" | "always" | "deny";

export const CONNECTOR_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  google: "Google",
  github: "GitHub",
  linear: "Linear",
  atlassian: "Atlassian",
  slack: "Slack",
  microsoft: "Microsoft",
  // the stand-in provider of local and test stacks (services/mrnote_workspace_vibe/connectors.py)
  mock: "Mock (local)",
};

export class WindowConnectorsRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

interface Question {
  readonly provider: string;
  readonly resolve: (decision: Decision) => void;
}

export function useWindowConnectors(pageId: string, windowTitle: string): {
  readonly windowConnectors?: (request: WindowConnectorsRequest) => Promise<unknown>;
  readonly notice: ReactNode;
} {
  const live = MRNOTE_WORKSPACE_ENABLED && !!pageId && !pageId.startsWith("preview:");
  const [question, setQuestion] = useState<Question | null>(null);
  const waiting = useRef<Question | null>(null);
  const denied = useRef(new Set<string>());
  const ask = useCallback(
    (provider: string) =>
      new Promise<Decision>((resolve) => {
        if (waiting.current) return resolve("deny");
        const next = { provider, resolve };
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

  const windowConnectors = useMemo(() => {
    if (!live) return undefined;
    const base = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}`;
    return async (request: WindowConnectorsRequest): Promise<unknown> => {
      if (request.op === "list") return apiGet(`${base}/connectors`);
      if (request.op !== "read" || typeof request.tool !== "string") throw new WindowConnectorsRefused("connector_request_invalid");
      const body = { tool: request.tool, args: request.args && typeof request.args === "object" ? request.args : {} };
      let provider = "";
      try {
        return await apiPost(`${base}/connectors`, body);
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.code !== "connector_consent_required") throw error;
        provider = typeof error.details?.provider === "string" ? error.details.provider : "";
      }
      if (!provider || denied.current.has(provider)) throw new WindowConnectorsRefused("connector_denied");
      const decision = await ask(provider);
      if (decision === "deny") {
        denied.current.add(provider);
        throw new WindowConnectorsRefused("connector_denied");
      }
      if (decision === "always") await apiPost(`${base}/consents`, { capability: `connector:${provider}` });
      return apiPost(`${base}/connectors`, decision === "once" ? { ...body, once: true } : body);
    };
  }, [live, pageId, ask]);

  const t = useTranslations("console-notebooks");
  const notice = question ? (
    <WindowNotice title={t("mrnoteWorkspace.workspace.vibeConnectorTitle")} scopeKey="connector" testId="vibe-connector-consent">
      <div role="alertdialog" aria-live="assertive" style={BOX_STYLE} data-testid="vibe-connector-question">
        <strong>{t("mrnoteWorkspace.workspace.vibeConnectorAsk", { title: windowTitle, provider: CONNECTOR_PROVIDER_NAMES[question.provider] ?? question.provider })}</strong>
        <span>{t("mrnoteWorkspace.workspace.vibeConnectorWarn")}</span>
        <div style={ROW_STYLE}>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-connector-once" onClick={() => answer("once")}>
            {t("vibeWindow.webHostOnce")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-connector-always" onClick={() => answer("always")}>
            {t("vibeWindow.webHostAlways")}
          </button>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-connector-deny" onClick={() => answer("deny")}>
            {t("vibeWindow.webHostDeny")}
          </button>
        </div>
      </div>
    </WindowNotice>
  ) : null;
  return { windowConnectors, notice };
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
