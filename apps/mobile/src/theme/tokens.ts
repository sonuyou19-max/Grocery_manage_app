import type { TextStyle } from 'react-native';

/**
 * Korb design tokens — source of truth is the approved design concept
 * (design spec artifact, v1 + optional-pricing revision).
 *
 * Dark mode is a re-pick, not an inversion: the accent brightens to hold
 * contrast, warn/crit shift warmer for low-light legibility.
 *
 * ---------------------------------------------------------------------------
 * Measured contrast, not judged contrast
 * ---------------------------------------------------------------------------
 *
 * Every ratio quoted below is WCAG 2.1 relative luminance, computed rather than
 * eyeballed, because eyeballing is what produced the two failures this comment
 * exists to record. Both looked fine on a good laptop display.
 *
 *   `line` was 1.15:1 against `bg`. Not a borderline value — a hairline that
 *   the panel of a cheap Android phone cannot physically render distinctly from
 *   its background. It now sits near 1.6:1, roughly where Material puts a
 *   divider: present when you look for it, silent when you don't.
 *
 *   `warn` was 3.44:1 on white and 2.95:1 on `warnSoft`, and it is used for
 *   13px body text — "~4 days left", the "Still good" chip, the RUNNING LOW
 *   heading. AA wants 4.5:1 for text that size. It failed on every surface it
 *   appears on, in the app's default light theme. Darkened until it clears on
 *   the worst of them (4.8:1 on `warnSoft`, 5.6:1 on white).
 *
 * `crit` was checked at the same time and passes — 5.0:1 on white, 4.8:1 in
 * dark mode — so it is deliberately unchanged. The red always looked like the
 * risky one and never was.
 */

export interface ThemeColors {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  warn: string;
  warnSoft: string;
  crit: string;
  critSoft: string;
  lime: string;
  /** Mesh-gradient background: an opaque base plus three drifting colour fields. */
  meshBase: string;
  meshA: string;
  meshB: string;
  meshC: string;
  /** Scrim laid over the blurred mesh so it stays subtle, never saturated. */
  meshScrim: string;
  /** Frosted-glass surfaces: translucent fill + thin, semi-transparent border. */
  glassFill: string;
  /**
   * The same surface where there is no blur under it — Android (see
   * components/frosted.tsx). A blur does two jobs: it softens, and it hides
   * whatever scrolls beneath. Without one, `glassFill` alone would leave list
   * rows legibly sliding under the tab bar and the sheets, so this is denser.
   * Still short of opaque, so the mesh's colour reads through and the surface
   * is glass rather than a panel.
   */
  glassSolid: string;
  /**
   * Overlays that sit on APP CONTENT rather than on the mesh — sheets, menus,
   * dialogs, the tab bar, the toast.
   *
   * Opaque, and that is the point. A card floats over a smooth gradient, so a
   * translucent fill there still reads as glass and there is nothing legible
   * behind it to distract. A menu floats over list rows and buttons, and at 90%
   * those show straight through: the first Android build without a real blur
   * behind them looked, in the user's words, "very bad". A blur used to hide
   * that regardless of alpha; nothing does now, so the fill has to.
   */
  overlaySolid: string;
  glassBorder: string;
  /** BlurView tint to use for glass/mesh in this scheme. */
  blurTint: 'light' | 'dark';
  /**
   * Korb Plus.
   *
   * Aubergine into beetroot — still a colour from the shop, but one nothing
   * else in the app wears on its own. (It was violet into teal, which is every
   * AI feature on every phone and said nothing about groceries.) Everything else in Korb is a shade of "your groceries"; Plus is a
   * different KIND of thing — something you buy — and it should be recognisable
   * as that across the three surfaces it appears on (the card, the badge, the
   * paywall) without a label.
   *
   * Reserved, with no exceptions. The tab bar's create button used to borrow
   * it, which had free users tapping a Plus-coloured button to make a free
   * list; that button is `yolk` now and the gradient means one thing again.
   */
  plusFrom: string;
  plusTo: string;
  /** Tint behind a Plus icon or sub-card. Low saturation; it sits under text. */
  plusSoft: string;
  /** Text and glyphs ON plusSoft. */
  plusInk: string;
  /**
   * The shelf-label yellow: price tags, and the one button that makes things.
   *
   * German supermarkets print prices on yellow, and that is all this colour is
   * for — "here is a price" and "here is where you add". It is never a status:
   * running low is `warn`, which is a brown you can read as text. This is far
   * too light to be text on a page (1.4:1) and must only ever be a fill with
   * `yolkInk` on it, which measures 11.4:1.
   */
  yolk: string;
  yolkInk: string;
}

export const palette: Record<'light' | 'dark', ThemeColors> = {
  light: {
    bg: '#F4F6EC',
    surface: '#FFFFFF',
    ink: '#141A10',
    muted: '#565F50',
    line: '#CBD0BF',
    accent: '#2E7442',
    accentInk: '#FFFFFF',
    accentSoft: '#E4EFE4',
    warn: '#8A5F0F',
    warnSoft: '#F6EDD8',
    crit: '#C93E22',
    critSoft: '#F9E6E0',
    lime: '#8CC63F',
    // Soft, bright daytime mesh — a pale field the frosted glass sits over.
    // Held well back since the baskets arrived: they carry the colour now, and a
    // busy field behind six saturated ones is two things asking to be looked at.
    meshBase: '#F1F4E8',
    meshA: '#CFE3CF',
    meshB: '#E6EDC9',
    meshC: '#DCE8E3',
    meshScrim: 'rgba(244,246,236,0.55)',
    glassFill: 'rgba(255,255,255,0.55)',
    glassSolid: 'rgba(252,253,248,0.9)',
    overlaySolid: '#FBFCF7',
    glassBorder: 'rgba(20,26,16,0.22)',
    blurTint: 'light',
    plusFrom: '#5A3A93',
    plusTo: '#8E2F6B',
    plusSoft: '#EDE6F7',
    plusInk: '#5A3A93',
    yolk: '#FFC93C',
    yolkInk: '#1B1A0E',
  },
  dark: {
    bg: '#10150E',
    surface: '#1D241A',
    ink: '#F1F4EA',
    muted: '#A3AF97',
    line: '#414A3B',
    accent: '#5FB878',
    accentInk: '#0E1A10',
    accentSoft: '#243B2A',
    warn: '#D9A83F',
    warnSoft: '#332A14',
    crit: '#E06A4C',
    critSoft: '#3A1F16',
    lime: '#8CC63F',
    // Dark, moody mesh — deep greens with a faint amber ember, kept muted.
    meshBase: '#0B0F09',
    meshA: '#1C3A28',
    meshB: '#13291E',
    meshC: '#2A3312',
    // Much lighter than the light-mode scrim, deliberately. A flat wash
    // compresses the mesh gradient into fewer 8-bit steps, and at low
    // luminance the eye resolves those steps as rings — see mesh-background.
    meshScrim: 'rgba(11,15,9,0.16)',
    glassFill: 'rgba(30,36,27,0.55)',
    glassSolid: 'rgba(26,32,23,0.9)',
    overlaySolid: '#1A2017',
    glassBorder: 'rgba(255,255,255,0.16)',
    blurTint: 'dark',
    // Lifted for the dark surface, and still 5.4:1 or better under white text.
    plusFrom: '#7A55C0',
    plusTo: '#A8447F',
    plusSoft: '#322848',
    plusInk: '#C9B6F0',
    yolk: '#F7C341',
    yolkInk: '#1B1A0E',
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

/**
 * The display face: Sofia Sans Condensed, Black. One file, headings only.
 *
 * Supermarket leaflets are set in heavy condensed type because they have to fit
 * a long word next to a price, and so does this app — "Einstellungen" and
 * "Lista zakupów" are headings here. A condensed face buys roughly a third more
 * letters per line than the system one, so titles can be bigger AND stop
 * wrapping. Covers every accent our seven languages use.
 *
 * Loaded by lib/fonts. Until it lands — or if it never does — the platform
 * falls back to the system font for the unknown family, which is merely plainer.
 *
 * `fontWeight: 'normal'` alongside it is load-bearing: the file IS the black
 * weight, and asking Android for 800 on top makes it draw a smeared fake bold.
 */
export const DISPLAY_FONT = 'KorbDisplay';

const display = { fontFamily: DISPLAY_FONT, fontWeight: 'normal' } as const;

/**
 * Two voices. Headings are the leaflet: big, condensed, black. Everything you
 * read rather than spot is the platform's own font, which is the one people's
 * phones are already tuned to.
 *
 * The floor is 13, and it is only for labels — body text is 17, the size iOS
 * itself uses, because this gets read at arm's length in a shop. Labels lost
 * their capitals: all-caps with wide tracking is slower to read, longer in
 * every language, and was being used forty times over at 11px.
 */
export const type: Record<
  'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyRegular' | 'sub' | 'label' | 'price',
  TextStyle
> = {
  display: { ...display, fontSize: 44, lineHeight: 47, letterSpacing: -0.4 },
  h1: { ...display, fontSize: 36, lineHeight: 39, letterSpacing: -0.3 },
  h2: { ...display, fontSize: 25, lineHeight: 29 },
  h3: { ...display, fontSize: 20, lineHeight: 24 },
  body: { fontSize: 17, fontWeight: '600' },
  bodyRegular: { fontSize: 17, fontWeight: '400' },
  sub: { fontSize: 14, fontWeight: '400' },
  label: { fontSize: 13, fontWeight: '700' },
  price: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
};
