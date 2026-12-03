/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
/**
 * A slide text box's or shape's run in its script faces (PPTX readings row
 * 1053).
 *
 * A DrawingML run names three faces -- `a:latin`, `a:ea`, `a:cs` -- and each
 * character draws from the slot of its script. The page states them as the
 * run's `fontFamily` (the Latin slot) and `scriptFaces` `{ ea, cs }` (the
 * faces its East Asian and complex-script words draw from): the shape a table
 * cell's `scriptFaces` has (row 833), and the meaning Word's run fonts have in
 * a document (the `fontFamily` / `fontCjkFamily` / `fontCsFamily` marks).
 *
 * ONE rule draws such a run, here and on the server
 * (`run_face_pieces`, apps/api/app/services/file_adapters/pptx/run_script_faces.py):
 * the per-character slot routing Word's fonts use
 * (`resolveFontScriptSlices`), which is the rule the reading before the row
 * cut a mixed run by -- so a run stating script faces draws exactly the
 * pieces that reading stored. The shared cases are
 * `presentation-run-script-faces.cases.json`.
 */

import { resolveFontScriptSlices } from "../components/office-ribbon/officeFontScriptSlots";

export interface RunScriptFaces {
  /** The face the run's East Asian words draw from (`a:ea`). */
  ea?: string;
  /** The face the run's complex-script words draw from (`a:cs`). */
  cs?: string;
}

const SLOTS = ["ea", "cs"] as const;
const plainFace = (value: unknown): value is string =>
  typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 200 &&
  !value.startsWith("+") && !/[<>\u0000-\u001f\\"';{}]/.test(value);

/** `value` as a run's `scriptFaces`, or undefined when it states no face. */
export function normalizeRunScriptFaces(value: unknown): RunScriptFaces | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: RunScriptFaces = {};
  for (const slot of SLOTS) {
    const face = (value as Record<string, unknown>)[slot];
    if (plainFace(face)) out[slot] = face;
  }
  return out.ea || out.cs ? out : undefined;
}

export function runScriptFacesEqual(a: RunScriptFaces | undefined, b: RunScriptFaces | undefined): boolean {
  return (a?.ea ?? undefined) === (b?.ea ?? undefined) && (a?.cs ?? undefined) === (b?.cs ?? undefined);
}

/** The face `style`'s East Asian words draw from: its script face, else its `fontFamily`. */
export function runEastAsianFace(style: { fontFamily?: string; scriptFaces?: RunScriptFaces } | undefined): string | undefined {
  return style?.scriptFaces?.ea ?? style?.fontFamily;
}

/**
 * THE way a run stating `scriptFaces` is drawn: `[words, face]` pieces, each
 * character from the slot of its script -- East Asian words from
 * `scriptFaces.ea`, complex-script words from `scriptFaces.cs`, everything
 * else (and the words of a slot the run does not state) from `fontFamily`.
 * Null for a run stating no script faces: it draws in its one `fontFamily`.
 */
export function presentationRunFacePieces(
  text: string,
  style: { fontFamily?: string; scriptFaces?: RunScriptFaces } | undefined,
): Array<[string, string]> | null {
  const faces = normalizeRunScriptFaces(style?.scriptFaces);
  const latin = style?.fontFamily;
  if (!faces || !latin || !text) return null;
  const pieces: Array<[string, string]> = [];
  for (const slice of resolveFontScriptSlices([
    { text, primary: latin, eastAsia: faces.ea ?? latin, complexScript: faces.cs ?? null },
  ])) {
    const face = slice.value ?? latin;
    const words = text.slice(slice.from, slice.to);
    const last = pieces[pieces.length - 1];
    if (last && last[1] === face) last[0] += words;
    else pieces.push([words, face]);
  }
  return pieces;
}

type RunLike = { readonly text: string; readonly style?: object };
type FacedStyle = { fontFamily?: string; scriptFaces?: RunScriptFaces } & Record<string, unknown>;

/**
 * `runs` with each run stating script faces cut into the pieces it draws,
 * each a run of one `fontFamily` (no `scriptFaces`): what every painter and
 * measurer of a text body takes. The same array when no run states any; a
 * field or an equation stays one piece, in the face of its first character.
 */
export function presentationRunsInDisplayFaces<T extends RunLike>(runs: readonly T[]): readonly T[] {
  if (!runs.some((run) => (run.style as FacedStyle | undefined)?.scriptFaces)) return runs;
  const out: T[] = [];
  for (const run of runs) {
    const style = run.style as FacedStyle | undefined;
    if (!style?.scriptFaces) {
      out.push(run);
      continue;
    }
    const { scriptFaces: _scriptFaces, ...plain } = style;
    const pieces = presentationRunFacePieces(run.text, style);
    if (!pieces) {
      // No Latin face of its own (or no words): not a run of this form, left as it is.
      out.push(run);
      continue;
    }
    if ("field" in run || "math" in run) {
      out.push({ ...run, style: { ...plain, fontFamily: pieces[0][1] } } as T);
      continue;
    }
    for (const [words, face] of pieces) {
      const piece: Record<string, unknown> = { ...plain, fontFamily: face };
      // The theme font the Latin slot follows is not these words'.
      if (face !== plain.fontFamily) delete piece.themeFontRole;
      out.push({ ...run, text: words, style: piece } as T);
    }
  }
  return out;
}

/**
 * The face the ribbon's font box shows for `words` of one run style: the face
 * they draw in -- an East Asian run's East Asian face, as before the row and
 * as PowerPoint's box shows the font of the words selected -- and undefined
 * (the box left empty) when they draw in more than one. No words (a caret):
 * the style's `fontFamily`, the face Latin words typed there take.
 */
export function presentationFontBoxFace(
  style: { fontFamily?: string; scriptFaces?: RunScriptFaces } | undefined,
  words: string,
): string | undefined {
  const pieces = presentationRunFacePieces(words, style);
  if (!pieces) return style?.fontFamily;
  const faces = new Set(pieces.filter(([text]) => text.trim() !== "").map(([, face]) => face));
  return faces.size === 1 ? [...faces][0] : faces.size === 0 ? style?.fontFamily : undefined;
}
