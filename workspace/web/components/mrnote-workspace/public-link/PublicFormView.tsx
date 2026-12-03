"use client";










/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import FormStyles from "@/components/databases/FormView.module.css";
import { FormFillCore, FormHead, type FormSource, type Sent, type Shown } from "@/components/databases/FormView";
import { PeopleContext } from "@/components/databases/cells";
import { useDbT } from "@/components/databases/ui";
import { isApiRequestError } from "@/lib/api";
import {
  editFormResponse, formResponseComments, openFormLink, ownFormResponse, reportFormLink, submitFormLink, submitFormLinkSigned,
  uploadFormLinkFile, type FormLinkOpened, type FormReportReason,
} from "@/lib/databases/form-links";
import { signInHref } from "@/lib/public-links";

import styles from "./PublicLinkView.module.css";

export default function PublicFormView({ code, opened }: { readonly code: string; readonly opened: FormLinkOpened }) {
  const t = useDbT();
  const tc = useTranslations("console-notebooks");
  const trap = useRef<HTMLInputElement | null>(null);
  const [reporting, setReporting] = useState(false);
  const signed = opened.mode === "workspace" || opened.mode === "signed_in";
  const source = useMemo<FormSource>(() => ({
    load: async () => {
      const fresh = await openFormLink(code);
      if (fresh.state !== "open") throw new Error(fresh.state);
      return { ...(fresh as unknown as Shown), accepting: true };
    },
    submit: async (answers) => (signed
      ? submitFormLinkSigned(code, answers)
      : submitFormLink(code, answers, String(opened.started ?? ""), trap.current?.value ?? "")) as Promise<Sent>,
    ...(signed ? {
      upload: (body: FormData) => uploadFormLinkFile(code, body),
      ownResponse: (rowId: string, token: string) => ownFormResponse(code, rowId, token),
      editResponse: (rowId: string, token: string, answers: Record<string, unknown>) => editFormResponse(code, rowId, token, answers),
      comments: (rowId: string, token: string, body?: string) => formResponseComments(code, rowId, token, body),
    } : {}),
  }), [code, opened.started, signed]);

  if (opened.state !== "open") {
    return (
      <div className={styles.page} data-testid="public-form" data-state={opened.state}>
        <div className={FormStyles.view}>
          <div className={`${FormStyles.sheet} ${FormStyles.sent}`}>
            <FormHead face={{ icon: String(opened.icon ?? ""), cover: String(opened.cover ?? "") }} />
            <h2 className={FormStyles.heading}>{opened.title || t("untitled")}</h2>
            {opened.state === "sign_in" ? (
              <>
                <p className={FormStyles.lead}>{opened.mode === "workspace" ? t("form.pub.signInWorkspace") : t("form.pub.signIn")}</p>
                <a className={FormStyles.submit} href={signInHref(code)} data-testid="public-form-sign-in">{tc("mrnoteWorkspace.publicLink.signIn")}</a>
              </>
            ) : <p className={FormStyles.lead} role="status" data-testid="public-form-closed">{opened.state === "suspended" ? t("form.pub.suspended") : t("form.closed")}</p>}
          </div>
        </div>
      </div>
    );
  }

  const notice = (
    <>
      {/* a person never sees this field; a robot fills it in */}
      {!signed && <input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className={styles.trap} defaultValue="" />}
      <p className={styles.formWarning} data-testid="public-form-warning">{t("form.pub.noSecrets")}</p>
    </>
  );
  return (
    <div className={styles.page} data-testid="public-form" data-state="open" data-mode={opened.mode}>
      <PeopleContext.Provider value={{ people: (opened.people ?? []).map((person) => ({ id: person.id, name: person.name })), me: null } as never}>
        <div className={FormStyles.view}>
          <FormFillCore source={source} t={t} notice={notice} guardExternal={opened.mode === "anyone"} />
        </div>
      </PeopleContext.Provider>
      <footer className={styles.formFooter}>
        <span>{opened.mode === "anyone" ? t("form.pub.anonymousNote") : t("form.pub.signedNote")}</span>
        <button type="button" className={styles.reportButton} data-testid="public-form-report" onClick={() => setReporting(true)}>{t("form.pub.report")}</button>
      </footer>
      {reporting && <ReportDialog code={code} onClose={() => setReporting(false)} />}
    </div>
  );
}

const REASONS: FormReportReason[] = ["phishing", "spam", "offensive", "other"];

function ReportDialog({ code, onClose }: { readonly code: string; readonly onClose: () => void }) {
  const t = useDbT();
  const [reason, setReason] = useState<FormReportReason>("phishing");
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed" | "too_many">("idle");
  const send = async () => {
    setState("sending");
    try {
      await reportFormLink(code, reason, note.trim());
      setState("sent");
    } catch (error) {
      setState(isApiRequestError(error) && error.status === 429 ? "too_many" : "failed");
    }
  };
  return (
    <div className={styles.reportBackdrop} role="presentation" onClick={onClose}>
      <div className={styles.reportDialog} role="dialog" aria-modal="true" aria-labelledby="public-form-report-title" data-testid="public-form-report-dialog"
        onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
        <h3 id="public-form-report-title">{t("form.pub.report")}</h3>
        {state === "sent" ? (
          <p role="status" data-testid="public-form-reported">{t("form.pub.reported")}</p>
        ) : (
          <>
            <fieldset className={styles.reportReasons}>
              <legend>{t("form.pub.reportWhy")}</legend>
              {REASONS.map((item) => (
                <label key={item}><input type="radio" name="reason" value={item} checked={reason === item} onChange={() => setReason(item)} />{t(`form.pub.reason.${item}`)}</label>
              ))}
            </fieldset>
            <textarea className={styles.reportNote} rows={3} maxLength={2000} value={note} placeholder={t("form.pub.reportNote")} aria-label={t("form.pub.reportNote")}
              onChange={(event) => setNote(event.target.value)} />
            {(state === "failed" || state === "too_many") && <p role="alert">{state === "too_many" ? t("form.tooMany") : t("form.failed")}</p>}
          </>
        )}
        <div className={styles.reportActions}>
          <button type="button" className={styles.reportButton} onClick={onClose}>{state === "sent" ? t("form.pub.close") : t("form.pub.cancel")}</button>
          {state !== "sent" && <button type="button" className={styles.primary} disabled={state === "sending"} data-testid="public-form-report-send" onClick={() => void send()}>{t("form.pub.reportSend")}</button>}
        </div>
      </div>
    </div>
  );
}
