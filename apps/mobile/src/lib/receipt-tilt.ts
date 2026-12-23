import decode from 'jpeg-js/lib/decoder';

/**
 * How far a photographed receipt leans, so it can be straightened before it is read.
 *
 * On a tilted receipt the price sits a row or two below its product. The reader
 * then puts real prices on the wrong products, the receipt still adds up, and
 * nothing looks wrong. On the eight worst test receipts the same reader got one
 * right as photographed and all but a few once they were straight.
 *
 * No AI in it. Printed rows are stripes, and stripes are sharpest seen edge on:
 * try each slant, add the ink up along it, and keep the slant where rows and gaps
 * separate most cleanly.
 */

/** Below this the rows line up well enough, and redrawing only softens the print. */
export const LEVEL = 1.25;

/** Beyond this it is not a tilt. A receipt lying on its side reads fine as it is. */
const STEEPEST = 20;

/** Long edge of the small copy that is measured. Rows still show as rows. */
export const MEASURED_EDGE = 800;

/** How much sharper the best slant must be than an ordinary one, to be believed. */
const CLEARLY = 3;

/** Enough specks of ink to see the rows, few enough for an old phone. */
const SPECKS = 14_000;

interface Grey {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/**
 * Every speck of print: darker than the paper on ALL FOUR sides of it.
 *
 * All four, because the longest straight line in most of these photos is not
 * print. It is the edge of the paper or of the table, dark on one side only, and
 * it would level the table instead of the receipt.
 */
function inkOf({ data, width, height }: Grey): { x: Float32Array; y: Float32Array; n: number } {
  const reach = Math.max(6, Math.round(Math.max(width, height) / 80));
  const wide = width + 1;
  const sums = new Float64Array(wide * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += data[y * width + x];
      sums[(y + 1) * wide + x + 1] = sums[y * wide + x + 1] + row;
    }
  }
  const mean = (left: number, top: number, right: number, bottom: number): number =>
    (sums[bottom * wide + right] - sums[top * wide + right] - sums[bottom * wide + left] + sums[top * wide + left]) /
    ((bottom - top) * (right - left));

  /*
   * How much darker than the paper, in half percents, and only the darkest kept.
   * A fixed line cannot serve both a fresh print and one bleached by a summer on
   * the dashboard: too strict and the faint one vanishes, too lax and the grain of
   * the photo counts as ink.
   */
  const found: number[] = [];
  const depth: number[] = [];
  const tally = new Uint32Array(201);
  for (let y = reach; y < height - reach; y += 1) {
    for (let x = reach; x < width - reach; x += 1) {
      const speck = data[y * width + x] + 1;
      const [l, t, r, b] = [x - reach, y - reach, x + reach + 1, y + reach + 1];
      const around = mean(l, t, r, b);
      if (around * 0.97 <= speck) continue;
      const side = speck * 1.02;
      if (mean(l, t, x, b) <= side || mean(x + 1, t, r, b) <= side) continue;
      if (mean(l, t, r, y) <= side || mean(l, y + 1, r, b) <= side) continue;
      const dark = Math.floor((1 - speck / around) * 200);
      found.push(y * width + x);
      depth.push(dark);
      tally[dark] += 1;
    }
  }
  let least = 200;
  for (let kept = tally[200]; least > 0 && kept + tally[least - 1] <= SPECKS; least -= 1) kept += tally[least - 1];
  const kept = found.filter((_, i) => depth[i] >= least);
  const n = kept.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = kept[i] % width;
    y[i] = Math.floor(kept[i] / width);
  }
  return { x, y, n };
}

/**
 * Degrees to turn the picture CLOCKWISE to level its rows, or 0 when it is level
 * already or nothing in it says. A receipt on its side is levelled on its side.
 */
export function tiltOf(picture: Grey): number {
  const ink = inkOf(picture);
  if (ink.n < 400) return 0;
  const span = Math.ceil(Math.max(picture.width, picture.height) * 1.5) * 2;
  const bins = new Float64Array(span);

  /** How cleanly rows and gaps separate, seen along this slant. */
  const sharpness = (along: Float32Array, across: Float32Array, degrees: number): number => {
    const slope = Math.tan((degrees * Math.PI) / 180);
    bins.fill(0);
    for (let i = 0; i < ink.n; i += 1) bins[Math.floor(across[i] - along[i] * slope + span / 2)] += 1;
    let score = 0;
    for (let i = 1; i < span; i += 1) score += (bins[i] - bins[i - 1]) ** 2;
    return score;
  };

  let best = { score: 0, degrees: 0, sideways: false };
  const all: number[] = [];
  for (const sideways of [false, true]) {
    const [along, across] = sideways ? [ink.y, ink.x] : [ink.x, ink.y];
    for (let degrees = -STEEPEST; degrees <= STEEPEST; degrees += 1) {
      const score = sharpness(along, across, degrees);
      all.push(score);
      if (score > best.score) best = { score, degrees, sideways };
    }
  }
  const ordinary = all.sort((a, b) => a - b)[all.length >> 1];
  const [along, across] = best.sideways ? [ink.y, ink.x] : [ink.x, ink.y];
  const near = best.degrees;
  for (let degrees = near - 0.75; degrees <= near + 0.75; degrees += 0.25) {
    const score = sharpness(along, across, degrees);
    if (score > best.score) best = { ...best, score, degrees };
  }
  if (best.score < ordinary * CLEARLY || Math.abs(best.degrees) >= STEEPEST) return 0;
  // Rows falling to the right are levelled by turning back, columns the other way.
  const turn = best.sideways ? best.degrees : -best.degrees;
  return Math.abs(turn) < LEVEL ? 0 : turn;
}

/** The same, from the small JPEG the picture tool hands back. */
export function tiltOfJpeg(base64: string): number {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  const { data, width, height } = decode(bytes, { useTArray: true, formatAsRGBA: false });
  // Green is most of what the eye calls brightness, and the print is black anyway.
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < grey.length; i += 1) grey[i] = data[i * 3 + 1];
  return tiltOf({ data: grey, width, height });
}
