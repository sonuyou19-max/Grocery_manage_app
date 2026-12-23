/**
 * Does a recap keep to its own rules, and to the numbers it was given?
 *
 * Nothing checked. Seven of ten stored recaps were longer than the prompt
 * allows, and one that spoke of 99 items instead of 3 would have been shown and
 * saved for the whole household. Prose cannot be proven right, but a number that
 * is nowhere in the data is certainly wrong, and that can be tested.
 *
 * Free of outside dependencies, so check-recap-payload.mjs runs the real thing.
 */

import { CONTENTS_CLAIM, EFFECT_CLAIM } from './claims.ts';
import { fold } from './fold.ts';

const MAX_SENTENCES = 3;
/** The prompt says 16. A little over is not worth asking twice for. */
const MAX_WORDS = 22;
/** Past this it is not a sentence any more, and is cut rather than shown. */
const HOPELESS_WORDS = 40;
const MAX_BOLD = 4;

/** Whole sentences, with the mark that ends them and an emoji that follows it. */
export function sentencesOf(text: string): string[] {
  return (
    text
      .match(/[^.!?…]*(?:[.!?…](?=[\d\p{L}])[^.!?…]*)*(?:[.!?…]+["”»)*]*\s*\p{Extended_Pictographic}*\uFE0F?|$)/gu)
      ?.map((s) => s.trim())
      .filter(Boolean) ?? []
  );
}

/** Every number in the data, however deep, and those inside names ("7 Up"). */
function numbersIn(value: unknown, into = new Set<number>()): Set<number> {
  if (typeof value === 'number') into.add(value);
  else if (typeof value === 'string') for (const n of numbersOf(value)) into.add(n);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => numbersIn(v, into));
  return into;
}

/** "1.234,50", "43.20", "12" as numbers, in either notation. */
function numbersOf(text: string): number[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map(([raw]) => {
    const parts = raw.split(/[.,]/);
    const last = parts[parts.length - 1];
    return parts.length > 1 && last.length !== 3
      ? Number(`${parts.slice(0, -1).join('')}.${last}`)
      : Number(parts.join(''));
  });
}

/** Whether every number is one we sent, give or take rounding to a whole. */
function grounded(sentence: string, allowed: Set<number>): boolean {
  return numbersOf(sentence).every((n) =>
    [...allowed].some((a) => a === n || Math.round(a) === n || Math.floor(a) === n || Math.ceil(a) === n),
  );
}

/**
 * "Full of iron and good for your heart". Food groups are what the recap is
 * about, so "mostly protein" is fine, and so is any word that is in the data:
 * somebody's list may well say "vitamin water".
 */
function claimsHealth(sentence: string, dataText: string): boolean {
  const folded = fold(sentence);
  const hit = EFFECT_CLAIM.exec(folded) ?? CONTENTS_CLAIM.exec(folded);
  return hit != null && !/^(protein|eiweiss|eiwit|bialk)/.test(hit[0]) && !dataText.includes(hit[0]);
}

export interface RecapVerdict {
  /** What to tell the model when asking once more. Empty when nothing is wrong. */
  problems: string[];
  /** The recap with everything that breaks a rule taken out, or null if nothing is left. */
  repaired: string | null;
}

export function checkRecap(raw: string, data: unknown): RecapVerdict {
  // "The last 7 days" is ours, not a figure from the data.
  const allowed = numbersIn(data).add(7);
  const dataText = fold(JSON.stringify(data));
  const text = raw.replace(/^\s*[-•*]\s+/gm, '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim();
  const sentences = sentencesOf(text);
  const problems: string[] = [];

  const invented = sentences.filter((s) => !grounded(s, allowed));
  if (invented.length > 0) {
    problems.push(`These sentences contain a number that is not in the data: ${invented.join(' ')}`);
  }
  const claims = sentences.filter((s) => claimsHealth(s, dataText));
  if (claims.length > 0) {
    problems.push(`Say nothing about health or nutrition, as here: ${claims.join(' ')}`);
  }
  if (!/[.!?…][*"”»)\s\p{Extended_Pictographic}\uFE0F]*$/u.test(text)) {
    problems.push('It stops in the middle of a sentence. Keep it shorter.');
  }
  if (sentences.length > MAX_SENTENCES) {
    problems.push(`It has ${sentences.length} sentences. Write 2 or 3.`);
  }
  if (sentences.some((s) => s.split(' ').length > MAX_WORDS)) {
    problems.push('A sentence is longer than 16 words. Split it or say less.');
  }

  /*
   * The repair only ever removes. An invented number goes with its sentence, and
   * so do a health claim and an endless or unfinished one; of
   * too many sentences the first two and the last stay, because the last is the
   * heads-up about what is running low.
   */
  const kept = sentences.filter(
    (s) =>
      grounded(s, allowed) &&
      !claimsHealth(s, dataText) &&
      s.split(' ').length <= HOPELESS_WORDS &&
      /[.!?…]/.test(s),
  );
  const chosen = kept.length > MAX_SENTENCES ? [...kept.slice(0, MAX_SENTENCES - 1), kept[kept.length - 1]] : kept;
  return { problems, repaired: chosen.length > 0 ? tidyBold(chosen.join(' ')) : null };
}

/** Four marks at most, always in pairs, and no other formatting. */
function tidyBold(text: string): string {
  let marks = 0;
  const paired = text.replace(/\*\*([^*]+)\*\*/g, (_, inner) =>
    ++marks <= MAX_BOLD ? `\u0001${inner}\u0001` : inner,
  );
  return paired.replace(/[*_#`]/g, '').replace(/\u0001/g, '**').replace(/\s+/g, ' ').trim();
}
