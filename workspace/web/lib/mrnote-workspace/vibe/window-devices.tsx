"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import WindowNotice from "@/components/notebook/WindowNotice";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { MRNOTE_WORKSPACE_ENABLED } from "@/lib/feature-flags";
import { WINDOW_DEVICES, type WindowDevice } from "@/lib/vibe-window/shared-app-runtime";

export type WindowDevicesRequest = { readonly op: "request" | "status"; readonly kinds?: readonly string[] };
type Decision = "once" | "always" | "deny";

/** The permissions-policy features each device needs in the frame's `allow`. */
const FEATURES: Readonly<Record<WindowDevice, readonly string[]>> = {
  camera: ["camera"],
  microphone: ["microphone"],
  geolocation: ["geolocation"],
  screen: ["display-capture"],
  motion: ["accelerometer", "gyroscope", "magnetometer"],
};

export class WindowDevicesRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function windowDeviceKinds(raw: unknown): WindowDevice[] {
  if (!Array.isArray(raw)) return [];
  return WINDOW_DEVICES.filter((device) => raw.includes(device));
}

/** The frame's `allow` for these devices ("" for none), in a fixed order so the same set is the same string. */
export function windowDeviceAllow(devices: Iterable<WindowDevice>): string {
  const held = new Set(devices);
  return WINDOW_DEVICES.filter((device) => held.has(device))
    .flatMap((device) => FEATURES[device].map((feature) => `${feature} *`))
    .join("; ");
}

interface Question {
  readonly kinds: readonly WindowDevice[];
  readonly resolve: (decision: Decision) => void;
}

export function useWindowDevices(pageId: string, windowTitle: string): {
  readonly windowDevices?: (request: WindowDevicesRequest) => Promise<unknown>;
  /** the frame's `allow` attribute: what the person has allowed this window */
  readonly allow: string;
  readonly notice: ReactNode;
} {
  const live = MRNOTE_WORKSPACE_ENABLED && !!pageId && !pageId.startsWith("preview:");
  const base = `/api/v1/mrnote-workspace/vibe-windows/${encodeURIComponent(pageId)}/consents`;
  const [granted, setGranted] = useState<ReadonlySet<WindowDevice>>(new Set());
  const grantedRef = useRef(granted);
  grantedRef.current = granted;
  const [always, setAlways] = useState<ReadonlySet<WindowDevice>>(new Set());
  const [question, setQuestion] = useState<Question | null>(null);
  const waiting = useRef<Question | null>(null);
  const denied = useRef(new Set<WindowDevice>());

  // what the person always allows, as the window's code is now
  useEffect(() => {
    if (!live) return;
    let current = true;
    apiGet<{ capabilities: string[] }>(base)
      .then((answer) => {
        if (!current) return;
        const kept = windowDeviceKinds((answer.capabilities || []).filter((c) => c.startsWith("device:")).map((c) => c.slice(7)));
        setAlways(new Set(kept));
        if (kept.length) setGranted((previous) => new Set([...previous, ...kept]));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [live, base]);

  const ask = useCallback(
    (kinds: readonly WindowDevice[]) =>
      new Promise<Decision>((resolve) => {
        if (waiting.current) return resolve("deny");
        const next = { kinds, resolve };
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

  const windowDevices = useMemo(() => {
    if (!live) return undefined;
    return async (request: WindowDevicesRequest): Promise<unknown> => {
      const held = grantedRef.current;
      if (request.op === "status") return { granted: WINDOW_DEVICES.filter((device) => held.has(device)) };
      const kinds = windowDeviceKinds(request.kinds);
      if (!kinds.length) throw new WindowDevicesRefused("devices_request_invalid");
      const missing = kinds.filter((device) => !held.has(device));
      if (!missing.length) return { granted: kinds };
      // a window that was told no is not asked about again while it stays open
      if (missing.some((device) => denied.current.has(device))) throw new WindowDevicesRefused("devices_denied");
      const decision = await ask(missing);
      if (decision === "deny") {
        for (const device of missing) denied.current.add(device);
        throw new WindowDevicesRefused("devices_denied");
      }
      if (decision === "always") {
        await Promise.all(missing.map((device) => apiPost(base, { capability: `device:${device}` })));
        setAlways((previous) => new Set([...previous, ...missing]));
      }
      // the frame loads again with the device in its `allow`; this answer may not reach the window that asked
      setGranted((previous) => new Set([...previous, ...missing]));
      return { granted: kinds, reload: true };
    };
  }, [live, base, ask]);

  const stop = useCallback(() => {
    const kept = [...always];
    setGranted(new Set());
    setAlways(new Set());
    for (const device of kept) void Promise.resolve(apiDelete(`${base}/${encodeURIComponent(`device:${device}`)}`)).catch(() => {});
  }, [always, base]);

  const t = useTranslations("console-notebooks");
  const names = (kinds: Iterable<WindowDevice>) => [...kinds].map((device) => t(`mrnoteWorkspace.workspace.vibeDevice_${device}`)).join(", ");
  let notice: ReactNode = null;
  if (question) {
    notice = (
      <WindowNotice title={t("mrnoteWorkspace.workspace.vibeDevicesTitle")} scopeKey="devices" testId="vibe-devices-consent">
        <div role="alertdialog" aria-live="assertive" style={BOX_STYLE} data-testid="vibe-devices-question">
          <strong>{t("mrnoteWorkspace.workspace.vibeDevicesAsk", { title: windowTitle, devices: names(question.kinds) })}</strong>
          <div style={ROW_STYLE}>
            <button type="button" style={BUTTON_STYLE} data-testid="vibe-devices-once" onClick={() => answer("once")}>
              {t("vibeWindow.webHostOnce")}
            </button>
            <button type="button" style={BUTTON_STYLE} data-testid="vibe-devices-always" onClick={() => answer("always")}>
              {t("vibeWindow.webHostAlways")}
            </button>
            <button type="button" style={BUTTON_STYLE} data-testid="vibe-devices-deny" onClick={() => answer("deny")}>
              {t("vibeWindow.webHostDeny")}
            </button>
          </div>
        </div>
      </WindowNotice>
    );
  } else if (granted.size) {
    notice = (
      <WindowNotice title={t("mrnoteWorkspace.workspace.vibeDevicesTitle")} scopeKey="devices-active" testId="vibe-devices-active">
        <div role="status" style={ACTIVE_STYLE}>
          <span>{t("mrnoteWorkspace.workspace.vibeDevicesActive", { devices: names(WINDOW_DEVICES.filter((device) => granted.has(device))) })}</span>
          <button type="button" style={BUTTON_STYLE} data-testid="vibe-devices-stop" onClick={stop}>
            {t("mrnoteWorkspace.workspace.vibeDevicesStop")}
          </button>
        </div>
      </WindowNotice>
    );
  }
  return { windowDevices, allow: windowDeviceAllow(granted), notice };
}

const BOX_STYLE: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" };
const ACTIVE_STYLE: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 12px", fontSize: 12.5 };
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
