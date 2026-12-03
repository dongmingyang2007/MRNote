"use client";

import { useEffect, useState } from "react";

import { Check, Copy, RefreshCw } from "@/components/office-ribbon/icons/houseIcons";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { agentHook, hookSigningExample, makeAgentHook, updateAgentHook, type AgentHook } from "@/lib/mrnote-workspace/connectors";

import type { T } from "./agentForm";
import styles from "./AgentSettings.module.css";

function CopyField({ t, value, testId, mono = true }: { t: T; value: string; testId?: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.copyField} data-mono={mono || undefined}>
      <pre data-testid={testId}>{value}</pre>
      <button type="button" className={styles.iconButton} aria-label={t("mrnoteWorkspace.agents.external.copy")} title={t("mrnoteWorkspace.agents.external.copy")}
        onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => undefined); }}>
        {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      </button>
    </div>
  );
}

export function AgentWebhook({ t, agentId, disabled }: { t: T; agentId: string | null; disabled: boolean }) {
  const [hook, setHook] = useState<AgentHook | null | undefined>(undefined);
  const [secret, setSecret] = useState<string | null>(null);
  const [schema, setSchema] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  useEffect(() => {
    if (!agentId) return;
    let live = true;
    void agentHook(agentId).then((found) => {
      if (!live) return;
      setHook(found);
      setSchema(found?.schema ? JSON.stringify(found.schema, null, 2) : "");
    }).catch(() => { if (live) setHook(null); });
    return () => { live = false; };
  }, [agentId]);
  if (!agentId) return <p className={styles.muted}>{t("mrnoteWorkspace.agents.webhook.afterSave")}</p>;
  const make = () => {
    setBusy(true);
    setError(null);
    void makeAgentHook(agentId).then((made) => { setHook(made); setSecret(made.secret ?? null); }).catch(() => setError(t("mrnoteWorkspace.agents.saveFailed"))).finally(() => setBusy(false));
  };
  const saveSchema = () => {
    let parsed: Record<string, unknown> | null = null;
    if (schema.trim()) {
      try { parsed = JSON.parse(schema) as Record<string, unknown>; } catch { setError(t("mrnoteWorkspace.agents.webhook.schemaInvalid")); return; }
    }
    setBusy(true);
    setError(null);
    void updateAgentHook(agentId, { schema: parsed ?? {} }).then(setHook).catch((failure) => setError((failure as { message?: string })?.message || t("mrnoteWorkspace.agents.webhook.schemaInvalid"))).finally(() => setBusy(false));
  };
  return (
    <div className={styles.webhook} data-testid="agent-webhook">
      <p className={styles.rowHint}>{t("mrnoteWorkspace.agents.webhook.lead")}</p>
      {hook === undefined ? <p className={styles.muted}>…</p> : hook === null ? (
        <button type="button" className={styles.runNow} disabled={disabled || busy} onClick={make} data-testid="agent-webhook-make">{t("mrnoteWorkspace.agents.webhook.make")}</button>
      ) : (
        <>
          <label className={styles.fieldLabel}>{t("mrnoteWorkspace.agents.webhook.url")}</label>
          <CopyField t={t} value={hook.url} testId="agent-webhook-url" />
          <label className={styles.fieldLabel}>{t("mrnoteWorkspace.agents.webhook.secret")}</label>
          {secret ? (
            <>
              <CopyField t={t} value={secret} testId="agent-webhook-secret" />
              <p className={styles.warnNote}>{t("mrnoteWorkspace.agents.webhook.secretOnce")}</p>
            </>
          ) : <p className={styles.muted}>{t("mrnoteWorkspace.agents.webhook.secretHidden")}</p>}
          <label className={styles.fieldLabel}>{t("mrnoteWorkspace.agents.webhook.signing")}</label>
          <CopyField t={t} value={hookSigningExample(hook.url)} />
          <label className={styles.fieldLabel} htmlFor={`agent-hook-schema-${agentId}`}>{t("mrnoteWorkspace.agents.webhook.schema")}</label>
          <textarea id={`agent-hook-schema-${agentId}`} className={styles.schema} rows={5} spellCheck={false} disabled={disabled} value={schema}
            placeholder='{"type": "object", "required": ["title"], "properties": {"title": {"type": "string"}}}' onChange={(event) => setSchema(event.target.value)} data-testid="agent-webhook-schema" />
          <div className={styles.fields}>
            <button type="button" className={styles.level} disabled={disabled || busy} onClick={saveSchema}>{t("mrnoteWorkspace.agents.webhook.saveSchema")}</button>
            <button type="button" className={styles.level} disabled={disabled || busy} onClick={() => setConfirmRotate(true)} data-testid="agent-webhook-rotate"><RefreshCw size={12} aria-hidden /> {t("mrnoteWorkspace.agents.webhook.rotate")}</button>
            <span className={styles.muted}>{t("mrnoteWorkspace.agents.webhook.received", { count: hook.received })}</span>
          </div>
        </>
      )}
      {error ? <p className={styles.warnNote} role="alert">{error}</p> : null}
      <ConfirmDialog open={confirmRotate} title={t("mrnoteWorkspace.agents.webhook.rotate")} body={t("mrnoteWorkspace.agents.webhook.rotateConfirm")}
        confirmLabel={t("mrnoteWorkspace.agents.webhook.rotate")} confirmVariant="destructive"
        onCancel={() => setConfirmRotate(false)} onConfirm={() => { setConfirmRotate(false); make(); }} />
    </div>
  );
}
