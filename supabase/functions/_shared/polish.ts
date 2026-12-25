/**
 * Polish bends the thing after an amount: "500 g białej kapusty" is "of white
 * cabbage", and no shelf label reads like that. The AI is asked to put the
 * ending back. What is here holds it to the ending, and to the right number.
 */

const words = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// Not the hooks under a and e: "mak" is poppy seed and "mąka" is flour.
const bare = (w: string): string => w.replace(/[óćńśźżł]/g, (c) => 'ocnszzl'['óćńśźżł'.indexOf(c)]);
/** Without the "e" that comes and goes: "ocet" and "octu", "cukier" and "cukru". */
const stem = (w: string): string => w.replace(/i?e([^aeiouy])$/, '$1');

/**
 * One word in two of its cases: "kapusty" and "kapusta". The front has to be the
 * same, three letters at least and all but the last two, so that "ser" does not
 * pass for "seler".
 */
export function sameWord(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)];
  const short = Math.min(x.length, y.length);
  if (short < 3 || Math.abs(x.length - y.length) > 3) return x === y;
  let same = 0;
  while (same < short && x[same] === y[same]) same += 1;
  return same >= Math.max(3, short - 2) || (stem(x) !== x && y.startsWith(stem(x))) || (stem(y) !== y && x.startsWith(stem(y)));
}

/** Of these there are no "-ki": one is a jajko, two are jajka. */
const NEUTER = /^(?:jaj|jabł|ud|skrzydeł|żeber|ciast|ziaren)/;

/** Many of them, from how one is called and how the line says "of many". */
function many(one: string, ofMany: string): string {
  if (/ych$/.test(ofMany)) return ofMany.replace(/ch$/, '').replace(/y$/, 'e');
  if (/ich$/.test(ofMany)) return ofMany.replace(/ch$/, 'e');
  if (/ów$/.test(ofMany)) {
    const root = ofMany.slice(0, -2);
    return root + (/[kg]$/.test(root) ? 'i' : /c$/.test(root) ? 'e' : 'y');
  }
  if (/ek$/.test(ofMany) && !NEUTER.test(ofMany) && /ka$/.test(one)) return `${one.slice(0, -1)}i`;
  return one;
}

/**
 * The name with as many of the thing as the line has. The AI calls "1 kg
 * ziemniaków" a "ziemniak", one potato.
 *
 * After two, three or four the line's own words are the plain plural already
 * ("2 cebule"). Otherwise its endings say so: "-ów", "-ych".
 */
export function asMany(name: string, line: string, amount: number | null, measured: boolean): string {
  const said = words(line);
  const few = !measured && amount != null && [2, 3, 4].includes(amount);
  let changed = 0;
  let kept = 0;
  const all = name.replace(/\p{L}+/gu, (w) => {
    const low = w.toLowerCase();
    const own = said.find((s) => s === low) ?? said.find((s) => sameWord(low, s));
    if (!own || own === low) return w;
    const right = few ? own : many(low, own);
    if (right === low) kept += 1;
    else changed += 1;
    return right === low ? w : /^\p{Lu}/u.test(w) ? right[0].toUpperCase() + right.slice(1) : right;
  });
  // Half of it bent one way and half the other is worse than one too few.
  return changed > 0 && kept === 0 ? all : name;
}
