"use client";







/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { Component, type ReactNode } from "react";

import { reportClientError } from "@/lib/errors/report-beacon";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export class MeetingPanelBoundary extends Component<{ t: Translate; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    try {
      reportClientError({ name: "MeetingPanelRenderFailed", message: error instanceof Error ? error.message : String(error) });
    } catch {
      // reporting never breaks the block
    }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { t } = this.props;
    return (
      <div className="mr-meeting__note mr-meeting__note--error" role="alert" data-testid="meeting-panel-failed">
        <span>{t("mrnoteWorkspace.meeting.error.generic")}</span>
        <span className="mr-meeting__failure-actions">
          <button type="button" className="mr-meeting__btn" onClick={() => this.setState({ failed: false })} data-testid="meeting-panel-retry">
            {t("mrnoteWorkspace.meeting.action.retry")}
          </button>
        </span>
      </div>
    );
  }
}
