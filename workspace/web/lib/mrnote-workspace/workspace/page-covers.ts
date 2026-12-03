/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export const COVER_COLOURS = ["mint", "sky", "violet", "rose", "amber", "slate", "aurora", "dawn"] as const;
export type CoverColour = (typeof COVER_COLOURS)[number];
export type CoverStyle = "flat" | "lit";

// the form's bands (FormView.module.css), the same stops
const FLAT: Record<CoverColour, string> = {
  mint: "linear-gradient(120deg, #b7ead9, #7fd3c0)",
  sky: "linear-gradient(120deg, #bfdcff, #8fbcf5)",
  violet: "linear-gradient(120deg, #d9ccff, #b3a0f2)",
  rose: "linear-gradient(120deg, #ffd0dc, #f5a3b8)",
  amber: "linear-gradient(120deg, #ffe2b0, #f6c26b)",
  slate: "linear-gradient(120deg, #d7dce4, #aab3c2)",
  aurora: "linear-gradient(120deg, #a8e6cf, #8fbcf5 55%, #b3a0f2)",
  dawn: "linear-gradient(120deg, #ffe2b0, #f5a3b8 60%, #b3a0f2)",
};

// MR's lit palettes (ConceptArtwork's TEAL / SKY / VIOLET / ROSE / AMBER / SLATE): top, bottom, and the second light
const LIT: Record<CoverColour, readonly [string, string, string]> = {
  mint: ["#4fc4b4", "#0a7d72", "#9fd8f7"],
  sky: ["#a5e3ff", "#2f9fd6", "#ffd08f"],
  violet: ["#c7b8ff", "#7a5ce0", "#ffd08f"],
  rose: ["#ffb3c3", "#e8577a", "#ffe08f"],
  amber: ["#ffe58f", "#f4b73c", "#ffc9a9"],
  slate: ["#e6eaf0", "#9aa6b5", "#9fd8f7"],
  aurora: ["#8ee0a5", "#4f6fe0", "#c7b8ff"],
  dawn: ["#ffe58f", "#e8577a", "#c7b8ff"],
};

function lit(colour: CoverColour): string {
  const [top, bottom, second] = LIT[colour];
  return [
    "radial-gradient(120% 140% at 8% -30%, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0) 55%)",
    `radial-gradient(90% 160% at 92% 130%, ${second}cc, rgba(255, 255, 255, 0) 60%)`,
    `linear-gradient(160deg, ${top}, ${bottom})`,
  ].join(", ");
}

export interface GalleryCover {
  readonly id: string;
  readonly colour: CoverColour;
  readonly style: CoverStyle;
  /** The CSS `background-image` that draws it. */
  readonly background: string;
}

export const COVER_GALLERY: readonly GalleryCover[] = [
  ...COVER_COLOURS.map((colour) => ({ id: `${colour}-lit`, colour, style: "lit" as const, background: lit(colour) })),
  ...COVER_COLOURS.map((colour) => ({ id: colour, colour, style: "flat" as const, background: FLAT[colour] })),
];

const BY_ID = new Map(COVER_GALLERY.map((cover) => [cover.id, cover]));

export function galleryCover(id: string): GalleryCover | undefined {
  return BY_ID.get(id);
}

 
export function randomGalleryCover(random: () => number = Math.random): GalleryCover {
  const lits = COVER_GALLERY.filter((cover) => cover.style === "lit");
  return lits[Math.min(lits.length - 1, Math.floor(random() * lits.length))];
}
