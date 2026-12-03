/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export interface SidePanelSaveState {
  save: "saving" | "saved" | "unsaved" | "failed";
  reason?: string;
}

/** What the container hears on each save state of its panel's editor (null: the panel closed or holds nothing yet). */
export interface SidePanelSaveEventDetail {
  address: string;
  state: SidePanelSaveState | null;
}

export const SIDE_PANEL_SAVE_EVENT = "mr-side-panel-save";






export function saveStatusOf(status: unknown, detail?: { reason?: string; message?: string }): SidePanelSaveState | null {
  if (status && typeof status === "object" && "save" in status) {
    const save = (status as SidePanelSaveState).save;
    return save === "saving" || save === "saved" || save === "unsaved" || save === "failed" ? (status as SidePanelSaveState) : null;
  }
  if (status === "saving" || status === "saved" || status === "unsaved") return { save: status };
  if (status === "save-failed") return { save: "failed", ...(detail?.message ? { reason: detail.message } : {}) };
  return null;
}

const lastState = new WeakMap<HTMLElement, SidePanelSaveState | null>();

/** Tell `container` its panel's save state (the panel does). */
export function tellSidePanelSave(container: HTMLElement, detail: SidePanelSaveEventDetail): void {
  lastState.set(container, detail.state);
  const View = container.ownerDocument.defaultView;
  if (View) container.dispatchEvent(new View.CustomEvent(SIDE_PANEL_SAVE_EVENT, { detail }));
}

/** The save state of the side panel of `container` (null: no panel, or nothing reported). */
export function sidePanelSaveState(container: HTMLElement): SidePanelSaveState | null {
  return lastState.get(container) ?? null;
}
