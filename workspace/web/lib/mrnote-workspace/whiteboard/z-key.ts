/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
export const Z_KEY_PATTERN = /^[0-9a-z]{0,63}[1-9a-z]$/u;

function digit(key: string, index: number): number {
  return index < key.length ? DIGITS.indexOf(key[index] as string) : 0;
}

/** A key strictly between `before` and `after` (null: the start or the end of the order). */
export function keyBetween(before: string | null, after: string | null): string {
  const low = before ?? "";
  if (after !== null && low >= after) throw new RangeError(`keyBetween: ${low} is not before ${after}`);
  let prefix = "";
  let open = after === null; // above `low` there is room up to the end
  for (let index = 0; index < 64; index += 1) {
    const a = digit(low, index);
    const b = open ? BASE : digit(after as string, index);
    if (a === b) {
      prefix += DIGITS[a];
      continue;
    }
    if (b - a > 1) return prefix + DIGITS[Math.floor((a + b) / 2)];
    // adjacent digits: keep `low`'s and look for room above the rest of `low`
    prefix += DIGITS[a];
    open = true;
  }
  throw new RangeError("keyBetween: keys too long");
}

/** `count` keys in order, all strictly between `before` and `after`. */
export function keysBetween(before: string | null, after: string | null, count: number): string[] {
  const keys: string[] = [];
  let low = before;
  for (let index = 0; index < count; index += 1) {
    low = keyBetween(low, after);
    keys.push(low);
  }
  return keys;
}

export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
