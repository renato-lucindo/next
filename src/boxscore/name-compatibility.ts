import { nameSimilarity, normalizePersonName } from "./matching-reference";

const particles = new Set(["da", "das", "de", "do", "dos", "e"]);
export const nameTokens = (name: string) =>
  normalizePersonName(name)
    .split(" ")
    .filter((t) => t && !particles.has(t));

/** Lowest compatibility offered to the reviewer. */
export const COMPATIBLE = 0.7;

function tokenScore(a: string, b: string): number {
  if (a === b) return 1;
  // Initials: "V." and "Vinicius".
  if (a.length === 1 || b.length === 1) return a[0] === b[0] ? 0.8 : 0;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 4) return 0;
  const similarity = nameSimilarity(a, b),
    distance = Math.round((1 - similarity) * long.length);
  if (distance <= 1 || (short.length >= 8 && distance <= 2)) return similarity;
  // Names cut by the document: "Nascim" and "Nascimento".
  return long.startsWith(short) ? 0.85 : 0;
}

/**
 * How compatible two person names are, from 0 to 1. Unlike a plain text
 * comparison, it accepts missing middle names, initials and cut surnames, because
 * the PDF usually prints the full name and the registry often keeps a short one.
 * It only ranks suggestions: a high value never proves identity.
 */
export function nameCompatibility(left: string, right: string): number {
  if (normalizePersonName(left) === normalizePersonName(right)) return 1;
  const a = nameTokens(left),
    b = nameTokens(right);
  if (Math.min(a.length, b.length) < 2) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const first = tokenScore(short[0], long[0]);
  if (!first) return 0;
  const free = long.slice(1);
  let total = first,
    missing = 0,
    fullSurname = false;
  for (const token of short.slice(1)) {
    let best = -1,
      value = 0;
    free.forEach((candidate, i) => {
      const s = tokenScore(token, candidate);
      if (s > value) {
        best = i;
        value = s;
      }
    });
    if (best < 0) missing++;
    else {
      if (token.length > 1 && free[best].length > 1) fullSurname = true;
      total += value;
      free.splice(best, 1);
    }
  }
  if (!fullSurname || missing > (short.length >= 4 ? 1 : 0)) return 0;
  // Each name present on one side only lowers the result a little.
  return Math.min(
    0.99,
    total / (short.length + 0.25 * (long.length - short.length)),
  );
}
