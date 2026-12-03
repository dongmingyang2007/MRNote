"use client";











/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RibbonDropdownMenuContent } from "@/components/office-ribbon/CupertinoRibbonMenu";

import styles from "./whiteboard.module.css";

export function QuickBar(props: { kind: string; label: string; style?: CSSProperties; motionState?: "open" | "closed"; children: ReactNode }) {
  return (
    <div
      className={styles.quickBar}
      data-whiteboard-toolbar=""
      role="toolbar"
      aria-label={props.label}
      data-testid="whiteboard-quickbar"
      data-ribbon-kind={props.kind}
      data-state={props.motionState ?? "open"}
      style={props.style}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {props.children}
    </div>
  );
}

export function QuickButton(props: { label: string; icon: ReactNode; onClick(): void; active?: boolean; disabled?: boolean; testId: string; shortcut?: string }) {
  return (
    <button
      type="button"
      className={styles.quickCommand}
      aria-label={props.label}
      title={props.shortcut ? `${props.label} (${props.shortcut})` : props.label}
      aria-pressed={props.active === undefined ? undefined : props.active}
      disabled={props.disabled}
      onClick={props.onClick}
      data-testid={props.testId}
    >
      {props.icon}
    </button>
  );
}

/** A command with choices: its icon (and a small chevron); a press opens its panel above the bar. */
export function QuickMenu(props: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  testId: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  wide?: boolean;
  chevron?: boolean;
}) {
  return (
    <DropdownMenu modal={false} open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={styles.quickCommand} data-menu="" aria-label={props.label} title={props.label} disabled={props.disabled} data-testid={props.testId}>
          {props.icon}
          {props.chevron === false ? null : (
            <svg className={styles.quickChevron} viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">
              <path d="M1.5 3l2.5 2.5L6.5 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </DropdownMenuTrigger>
      <RibbonDropdownMenuContent side="top" align="center" sideOffset={8} className={`note-editor-toolbar-menu ${styles.quickPanel}`} data-wide={props.wide ? "" : undefined} data-testid={`${props.testId}-panel`}>
        {props.children}
      </RibbonDropdownMenuContent>
    </DropdownMenu>
  );
}

export function QuickSeparator() {
  return <span className={styles.quickSeparator} aria-hidden="true" />;
}

/** A row of choices inside a panel (weights, dashes, alignments): small labelled buttons, the current one lit. */
export function QuickChoices<T extends string | number>(props: { label: string; value: T | null; choices: readonly { value: T; label: string; icon?: ReactNode }[]; onPick(value: T): void; disabled?: boolean; testId: string }) {
  return (
    <div className={styles.quickChoices} role="group" aria-label={props.label} data-testid={props.testId}>
      <span className={styles.quickChoicesLabel}>{props.label}</span>
      <div className={styles.quickChoicesRow}>
        {props.choices.map((choice) => (
          <button
            key={String(choice.value)}
            type="button"
            className={styles.quickChoice}
            aria-pressed={props.value === choice.value}
            aria-label={choice.label}
            title={choice.label}
            disabled={props.disabled}
            onClick={() => props.onPick(choice.value)}
            data-testid={`${props.testId}-${String(choice.value)}`}
          >
            {choice.icon ?? choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A colour swatch as a command's icon: filled (fill), ringed (outline), or underlining a letter (text colour). */
export function QuickSwatch({ color, as = "fill", glyph }: { color: string | null | undefined; as?: "fill" | "ring" | "under"; glyph?: string }) {
  const paint = color && color !== "none" && color !== "transparent" ? color : null;
  if (as === "under")
    return (
      <span className={styles.quickGlyph} aria-hidden="true">
        {glyph ?? "A"}
        <span className={styles.quickUnder} style={{ background: paint ?? "transparent" }} data-none={paint ? undefined : ""} />
      </span>
    );
  return <span className={styles.quickSwatch} data-as={as} data-none={paint ? undefined : ""} style={{ ["--quick-swatch" as string]: paint ?? "transparent" }} aria-hidden="true" />;
}

/**
 * A command whose choices are one of the Office ribbon's own groups (a SmartArt's layouts, its colours and styles):
 * the group shown as it stands in a panel above the bar, as a folded ribbon group's (RibbonParts); a press outside
 * closes it.
 */
export function QuickFold(props: { label: string; icon: ReactNode; disabled?: boolean; testId: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if ((target && hostRef.current?.contains(target)) || target?.closest?.("[data-radix-popper-content-wrapper], [role='menu'], [role='listbox'], [role='dialog']")) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  return (
    <span ref={hostRef} className={styles.quickFold}>
      <button
        type="button"
        className={styles.quickCommand}
        data-menu=""
        data-state={open ? "open" : "closed"}
        aria-label={props.label}
        aria-expanded={open}
        title={props.label}
        disabled={props.disabled}
        onClick={() => setOpen((now) => !now)}
        data-testid={props.testId}
      >
        {props.icon}
        <svg className={styles.quickChevron} viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">
          <path d="M1.5 3l2.5 2.5L6.5 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && !props.disabled ? (
        <div className={`${styles.ribbonFoldPanel} office-ribbon-skin`} role="group" aria-label={props.label} data-testid={`${props.testId}-panel`} data-ribbon-inline-contents="">
          {props.children}
        </div>
      ) : null}
    </span>
  );
}
