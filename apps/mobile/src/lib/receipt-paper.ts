/** What receipts are printed on, wherever one is drawn. The same in dark mode:
 *  the paper in your hand does not turn black either. */
export const PAPER = '#FFFFFF';
export const PRINT = '#1B1F17';
export const FAINT = '#6A7163';
/** How deep the torn edge goes. */
export const TOOTH = 9;

/** The torn edge as an SVG path, `w` wide and TOOTH tall. `down` for the bottom
 *  of the paper, otherwise the top. */
export const torn = (w: number, down: boolean): string => {
  const n = Math.max(1, Math.round(w / (TOOTH * 1.6)));
  const step = w / n;
  let d = down ? 'M 0 0' : `M 0 ${TOOTH}`;
  for (let i = 0; i < n; i += 1) {
    const mid = (i + 0.5) * step;
    d += down ? ` L ${mid} ${TOOTH} L ${(i + 1) * step} 0` : ` L ${mid} 0 L ${(i + 1) * step} ${TOOTH}`;
  }
  return `${d} Z`;
};
