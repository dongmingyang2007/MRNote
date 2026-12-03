"use client";












/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";

import { AlertTriangle, Loader2, Plus, SelectionCheck, X } from "@/components/console/calendar/CalendarIcons";
import calendarStyles from "@/components/console/calendar/MemoryCalendar.module.css";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { PointerContextMenu, type PointerContextMenuEntry } from "@/components/ui/PointerContextMenu";
import { Link2, MoreHorizontal, RefreshCw } from "@/components/office-ribbon/icons/houseIcons";
import { isApiRequestError } from "@/lib/api";
import { MEMORY_CALENDAR_COLOR_HEX, MEMORY_CALENDAR_COLORS, type MemoryCalendarColor } from "@/lib/memory-calendar";
import {
  SUBSCRIPTION_REFRESH_CHOICES,
  looksLikeCalendarLink,
  type CalendarSubscription,
  type CalendarSubscriptionsState,
} from "@/lib/mrnote-workspace/calendar/subscriptions";

import styles from "./SubscribedCalendars.module.css";
import { Select } from "@/components/ui/FieldControls";

const K = "mrnoteWorkspace.calendar.subscriptions";
const FAILURES = new Set([
  "unreachable",
  "blocked_address",
  "timeout",
  "too_large",
  "unauthorized",
  "not_found",
  "http_error",
  "too_many_redirects",
  "not_calendar",
  "too_many_events",
]);

function failureKey(code: string | null | undefined): string {
  return code && FAILURES.has(code) ? `${K}.error.${code}` : `${K}.error.generic`;
}

/** The reason a request was refused, as the person is told it. */
function refusalKey(error: unknown): string {
  if (isApiRequestError(error)) {
    const code = error.code ?? "";
    if (code === "already_subscribed") return `${K}.error.already`;
    if (code === "too_many_subscriptions") return `${K}.error.tooMany`;
    if (code === "invalid_subscription_url") return `${K}.error.badLink`;
    if (code.startsWith("subscription_")) return failureKey(code.slice("subscription_".length));
  }
  return `${K}.error.generic`;
}

export function SubscribedCalendars({ state }: { readonly state: CalendarSubscriptionsState }) {
  const t = useTranslations("console-notebooks");
  const locale = useLocale();
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<CalendarSubscription | null>(null);
  const [leaving, setLeaving] = useState<CalendarSubscription | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const say = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  }, []);
  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  const when = useCallback(
    (iso: string | null) => {
      if (!iso) return t(`${K}.status.never`);
      return t(`${K}.status.lastSynced`, {
        time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)),
      });
    },
    [locale, t],
  );

  const refreshLabel = (minutes: number) => t(`${K}.refresh.m${minutes}`);
  const open = menu ? state.subscriptions.find((item) => item.id === menu.id) : undefined;
  const entries: PointerContextMenuEntry[] = open
    ? [
        { id: "rename", label: t(`${K}.menu.rename`), testId: "calendar-subscription-rename", onSelect: () => setRenaming(open) },
        {
          id: "color",
          label: t(`${K}.menu.color`),
          testId: "calendar-subscription-color",
          onSelect: () => undefined,
          submenu: MEMORY_CALENDAR_COLORS.map((color) => ({
            id: `color-${color}`,
            label: t(`dashboard.calendar.color.${color}`),
            checked: open.color === color,
            icon: <span className={styles.swatch} style={{ background: MEMORY_CALENDAR_COLOR_HEX[color] }} aria-hidden="true" />,
            onSelect: () => void state.change(open.id, { color }).catch(() => say(t(`${K}.error.generic`))),
          })),
        },
        {
          id: "refresh-every",
          label: t(`${K}.menu.refreshEvery`),
          detail: refreshLabel(open.refresh_minutes),
          testId: "calendar-subscription-refresh-every",
          onSelect: () => undefined,
          submenu: SUBSCRIPTION_REFRESH_CHOICES.map((minutes) => ({
            id: `every-${minutes}`,
            label: refreshLabel(minutes),
            checked: open.refresh_minutes === minutes,
            onSelect: () => void state.change(open.id, { refresh_minutes: minutes }).catch(() => say(t(`${K}.error.generic`))),
          })),
        },
        {
          id: "refresh-now",
          label: t(`${K}.menu.refreshNow`),
          icon: <RefreshCw size={16} aria-hidden="true" />,
          testId: "calendar-subscription-refresh-now",
          busy: state.refreshing.has(open.id),
          onSelect: () =>
            void state
              .refresh(open.id)
              .then(() => undefined)
              .catch(() => say(t(`${K}.error.generic`))),
        },
        {
          id: "copy",
          label: t(`${K}.menu.copyLink`),
          icon: <Link2 size={16} aria-hidden="true" />,
          testId: "calendar-subscription-copy",
          onSelect: () =>
            void navigator.clipboard
              .writeText(open.url)
              .then(() => say(t(`${K}.linkCopied`)))
              .catch(() => say(t(`${K}.error.generic`))),
        },
        { id: "sep", separator: true },
        { id: "unsubscribe", label: t(`${K}.menu.unsubscribe`), danger: true, testId: "calendar-subscription-unsubscribe", onSelect: () => setLeaving(open) },
      ]
    : [];

  return (
    <div className={`${calendarStyles.sourceSection} ${styles.section}`} data-touch-scale="none" data-testid="calendar-subscriptions">
      <h2>{t(`${K}.section`)}</h2>
      {state.subscriptions.map((sub) => {
        const busy = state.refreshing.has(sub.id);
        return (
          <div key={sub.id} className={styles.row} data-testid="calendar-subscription">
            <button
              type="button"
              data-calendar-semantic-target="44"
              className={`${calendarStyles.sourceToggle} ${sub.visible ? calendarStyles.activeSource : ""} ${styles.toggle}`}
              aria-pressed={sub.visible}
              title={sub.last_error ? t(failureKey(sub.last_error)) : when(sub.last_success_at)}
              onClick={() => void state.change(sub.id, { visible: !sub.visible }).catch(() => say(t(`${K}.error.generic`)))}
            >
              <span
                className={`${calendarStyles.sourceCheck} ${styles.check}`}
                style={sub.visible ? { background: MEMORY_CALENDAR_COLOR_HEX[sub.color], borderColor: MEMORY_CALENDAR_COLOR_HEX[sub.color] } : { borderColor: MEMORY_CALENDAR_COLOR_HEX[sub.color] }}
                aria-hidden="true"
              >
                {sub.visible ? <SelectionCheck size={14} /> : null}
              </span>
              <span className={styles.name}>{sub.name}</span>
              <span className={styles.state} aria-live="polite">
                {busy ? (
                  <Loader2 size={14} className="is-spinning" aria-label={t(`${K}.status.refreshing`)} />
                ) : sub.last_error ? (
                  <AlertTriangle size={14} className={styles.warn} aria-label={t(failureKey(sub.last_error))} />
                ) : null}
              </span>
            </button>
            <button
              type="button"
              className={styles.more}
              aria-label={t(`${K}.more`, { name: sub.name })}
              aria-haspopup="menu"
              data-testid="calendar-subscription-more"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setMenu({ id: sub.id, x: box.left, y: box.bottom + 4 });
              }}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        data-calendar-semantic-target="44"
        className={`${calendarStyles.sourceToggle} ${styles.add}`}
        data-testid="calendar-subscribe"
        onClick={() => setAdding(true)}
      >
        <span className={styles.addIcon} aria-hidden="true">
          <Plus appearance="symbol" size={14} />
        </span>
        <span>{t(`${K}.add`)}</span>
      </button>
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}
      {menu && open ? (
        <PointerContextMenu x={menu.x} y={menu.y} label={t(`${K}.more`, { name: open.name })} heading={open.name} entries={entries} onClose={() => setMenu(null)} testId="calendar-subscription-menu" />
      ) : null}
      {adding ? <SubscribeDialog state={state} onClosed={() => setAdding(false)} /> : null}
      {renaming ? (
        <RenameDialog
          subscription={renaming}
          onCancel={() => setRenaming(null)}
          onSave={(name) => {
            const id = renaming.id;
            setRenaming(null);
            void state.change(id, { name }).catch(() => say(t(`${K}.error.generic`)));
          }}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(leaving)}
        title={t(`${K}.unsubscribeTitle`, { name: leaving?.name ?? "" })}
        body={t(`${K}.unsubscribeBody`)}
        confirmLabel={t(`${K}.menu.unsubscribe`)}
        confirmVariant="destructive"
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const id = leaving?.id;
          setLeaving(null);
          if (id) void state.remove(id).catch(() => say(t(`${K}.error.generic`)));
        }}
      />
    </div>
  );
}

/** The card the .ics import uses, closing with its own motion (180 ms) before it is taken away. */
function useDialogClose(onClosed: () => void, busy: boolean) {
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);
  const close = useCallback(() => {
    if (busy || timer.current !== null) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onClosed();
      return;
    }
    setClosing(true);
    timer.current = window.setTimeout(onClosed, 180);
  }, [busy, onClosed]);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);
  return { closing, close };
}

function SubscribeDialog({ state, onClosed }: { readonly state: CalendarSubscriptionsState; readonly onClosed: () => void }) {
  const t = useTranslations("console-notebooks");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState<MemoryCalendarColor | null>(null);
  const [refresh, setRefresh] = useState<number>(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { closing, close } = useDialogClose(onClosed, busy);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);
  const usable = looksLikeCalendarLink(url);

  const submit = async () => {
    if (!usable || busy) return;
    setBusy(true);
    setError(null);
    try {
      await state.subscribe({ url: url.trim(), name: name.trim() || undefined, color: color ?? undefined, refresh_minutes: refresh });
      setBusy(false);
      onClosed();
    } catch (failure) {
      setBusy(false);
      setError(t(refusalKey(failure)));
    }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className={calendarStyles.icsOverlay}
      data-state={closing ? "closing" : "open"}
      onPointerDown={(event) => {
        if (event.currentTarget === event.target) close();
      }}
    >
      <section
        className={`${calendarStyles.icsDialog} ${styles.dialog}`}
        data-state={closing ? "closing" : "open"}
        data-testid="calendar-subscribe-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-subscribe-title"
      >
        <header className={calendarStyles.icsDialogHeader}>
          <span className={calendarStyles.icsDialogIcon} aria-hidden="true">
            <Link2 size={20} />
          </span>
          <div>
            <h2 id="calendar-subscribe-title">{t(`${K}.dialogTitle`)}</h2>
            <p>{t(`${K}.dialogDescription`)}</p>
          </div>
          <button type="button" className={calendarStyles.icsCloseButton} aria-label={t("dashboard.calendar.close")} disabled={busy} onClick={close}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className={styles.field}>
            <span>{t(`${K}.urlLabel`)}</span>
            <input
              ref={inputRef}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder={t(`${K}.urlPlaceholder`)}
              value={url}
              disabled={busy}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
              data-testid="calendar-subscribe-url"
            />
          </label>
          <label className={styles.field}>
            <span>{t(`${K}.nameLabel`)}</span>
            <input type="text" maxLength={200} placeholder={t(`${K}.namePlaceholder`)} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} data-testid="calendar-subscribe-name" />
          </label>
          <div className={styles.field} role="radiogroup" aria-label={t(`${K}.colorLabel`)}>
            <span>{t(`${K}.colorLabel`)}</span>
            <div className={styles.swatches}>
              {MEMORY_CALENDAR_COLORS.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  role="radio"
                  aria-checked={color === choice}
                  aria-label={t(`dashboard.calendar.color.${choice}`)}
                  title={t(`dashboard.calendar.color.${choice}`)}
                  className={styles.swatchButton}
                  style={{ background: MEMORY_CALENDAR_COLOR_HEX[choice] }}
                  disabled={busy}
                  onClick={() => setColor(color === choice ? null : choice)}
                >
                  {color === choice ? <SelectionCheck size={13} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          </div>
          <label className={styles.field}>
            <span>{t(`${K}.refreshLabel`)}</span>
            <Select value={refresh} disabled={busy} onChange={(event) => setRefresh(Number(event.target.value))} data-testid="calendar-subscribe-refresh">
              {SUBSCRIPTION_REFRESH_CHOICES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t(`${K}.refresh.m${minutes}`)}
                </option>
              ))}
            </Select>
          </label>
          {error ? (
            <p className={calendarStyles.icsError} role="alert" data-testid="calendar-subscribe-error">
              <AlertTriangle size={16} aria-hidden="true" />
              {error}
            </p>
          ) : null}
          <footer className={calendarStyles.icsDialogFooter}>
            <button type="button" className={calendarStyles.icsSecondaryButton} disabled={busy} onClick={close}>
              {t(`${K}.cancel`)}
            </button>
            <button type="submit" className={calendarStyles.icsPrimaryButton} disabled={!usable || busy} data-testid="calendar-subscribe-submit">
              {busy ? <Loader2 size={16} className="is-spinning" aria-hidden="true" /> : null}
              {busy ? t(`${K}.subscribing`) : t(`${K}.subscribe`)}
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}

function RenameDialog({ subscription, onCancel, onSave }: { readonly subscription: CalendarSubscription; readonly onCancel: () => void; readonly onSave: (name: string) => void }) {
  const t = useTranslations("console-notebooks");
  const [name, setName] = useState(subscription.custom_name || subscription.name);
  const { closing, close } = useDialogClose(onCancel, false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.select(), 0);
    return () => window.clearTimeout(id);
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className={calendarStyles.icsOverlay}
      data-state={closing ? "closing" : "open"}
      onPointerDown={(event) => {
        if (event.currentTarget === event.target) close();
      }}
    >
      <section className={`${calendarStyles.icsDialog} ${styles.dialog} ${styles.small}`} data-state={closing ? "closing" : "open"} role="dialog" aria-modal="true" aria-labelledby="calendar-rename-title">
        <header className={calendarStyles.icsDialogHeader}>
          <span className={calendarStyles.icsDialogIcon} aria-hidden="true">
            <Link2 size={20} />
          </span>
          <div>
            <h2 id="calendar-rename-title">{t(`${K}.renameTitle`)}</h2>
            {subscription.feed_name ? <p>{t(`${K}.renameHint`, { name: subscription.feed_name })}</p> : null}
          </div>
          <button type="button" className={calendarStyles.icsCloseButton} aria-label={t("dashboard.calendar.close")} onClick={close}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            onSave(name.trim());
          }}
        >
          <label className={styles.field}>
            <span>{t(`${K}.nameLabel`)}</span>
            <input ref={inputRef} type="text" maxLength={200} value={name} placeholder={subscription.feed_name} onChange={(event) => setName(event.target.value)} data-testid="calendar-subscription-name" />
          </label>
          <footer className={calendarStyles.icsDialogFooter}>
            <button type="button" className={calendarStyles.icsSecondaryButton} onClick={close}>
              {t(`${K}.cancel`)}
            </button>
            <button type="submit" className={calendarStyles.icsPrimaryButton}>
              {t(`${K}.save`)}
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}
