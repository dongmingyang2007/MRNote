"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useState } from "react";

import { useWorkspaceMe } from "@/lib/use-workspace-me";
import { aiEgressRefusal, allowAiEgressWorkload } from "@/lib/workspace/ai-egress";

const K = (key: string) => `mrnoteWorkspace.meeting.${key}`;

/** The reason a failure code is said with. */
export function meetingFailureReason(code: string): string {
  const bare = code.replace(/^batch:/, "");
  const egress = aiEgressRefusal(bare);
  if (egress === "not_allowed") return "failure.egress";
  if (egress === "service_missing") return "failure.serviceMissing";
  if (bare === "transcript_empty" || bare === "no_audio" || bare === "transcription_audio_duration_invalid" || bare.endsWith("too_short")) return "failure.tooShort";
  if (bare === "meeting_daily_limit_reached") return "error.meeting_daily_limit_reached";
  // the provider could not fetch the recording (its download failed): said as such, not as a server error
  if (bare === "transcription_audio_unreachable" || bare === "transcription_audio_unavailable") return "failure.audioUnreachable";
  if (bare.startsWith("transcription_provider") || bare.startsWith("transcription_upload")) return "failure.provider";
  return "failure.unknown";
}

export function MeetingFailure({ t, code, editable, canRetry, onRetry }: {
  t: (key: string, values?: Record<string, string | number>) => string;
  code: string;
  editable: boolean;
  canRetry: boolean;
  onRetry: () => Promise<void> | void;
}) {
  const reason = meetingFailureReason(code);
  const notAllowed = reason === "failure.egress";
  const me = useWorkspaceMe({ enabled: notAllowed });
  const admin = me.data?.role === "owner" || me.data?.role === "admin";
  const [confirm, setConfirm] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [enableFailed, setEnableFailed] = useState(false);
  return (
    <div className="mr-meeting__note mr-meeting__note--error mr-meeting__failure" role="alert" data-testid="meeting-failure" data-reason={reason}>
      <span data-testid="meeting-failure-reason">{t(K(reason))}</span>
      {enableFailed ? <span className="mr-meeting__failure-sub">{t(K("failure.enableFailed"))}</span> : null}
      <span className="mr-meeting__failure-actions">
        {notAllowed && editable && admin ? (
          <>
            <button type="button" className="mr-meeting__btn mr-meeting__btn--primary" disabled={enabling} onClick={() => setConfirm(true)} data-testid="meeting-failure-enable">
              {t(K("failure.enableBeijing"))}
            </button>
          </>
        ) : null}
        {notAllowed && !admin ? <span className="mr-meeting__failure-sub" data-testid="meeting-failure-ask-admin">{t(K("failure.askAdmin"))}</span> : null}
        {canRetry ? (
          <button type="button" className="mr-meeting__btn" onClick={() => void onRetry()} data-testid="meeting-failure-retry">{t(K("action.retry"))}</button>
        ) : null}
      </span>
      {confirm ? (
        // said where the audio goes before it is turned on, in the note itself (see the header: no dialog here)
        <span className="mr-meeting__failure-confirm" role="group" aria-label={t(K("failure.enableConfirmTitle"))} data-testid="meeting-failure-confirm">
          <span className="mr-meeting__failure-sub">{t(K("failure.enableConfirmBody"))}</span>
          <span className="mr-meeting__failure-actions">
            <button
              type="button"
              className="mr-meeting__btn mr-meeting__btn--primary"
              data-testid="meeting-failure-confirm-enable"
              onClick={() => {
                setConfirm(false);
                setEnabling(true);
                setEnableFailed(false);
                void allowAiEgressWorkload("document_transcription")
                  .then(async () => { if (canRetry) await onRetry(); })
                  .catch(() => setEnableFailed(true))
                  .finally(() => setEnabling(false));
              }}
            >
              {t(K("failure.enableConfirm"))}
            </button>
            <button type="button" className="mr-meeting__btn" onClick={() => setConfirm(false)} data-testid="meeting-failure-confirm-cancel">
              {t(K("action.cancel"))}
            </button>
          </span>
        </span>
      ) : null}
    </div>
  );
}
