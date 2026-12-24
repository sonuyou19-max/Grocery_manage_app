import type { ReactNode } from 'react';
import { useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { cancelAnimation, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';

import { ItemPicture } from '@/components/item-picture';
import { Receipt } from '@/components/first-run/sets';
import { aisleTint } from '@/lib/aisle';
import { receiptPaper, shelfFor } from '@/lib/first-run';
import { DURATION } from '@/lib/motion';
import type { ReceiptSource } from '@/lib/receipt-source';
import { FAINT, PAPER, PRINT, TOOTH, torn } from '@/lib/receipt-paper';
import { useLocale } from '@/store/locale';
import { useTheme } from '@/theme';

/**
 * Receipts, drawn as receipts.
 *
 * Paper is paper: white with dark print on it in dark mode too, torn along the
 * edge the till tore it. Everything about a receipt in the app sits on one of
 * these, from the first run's scene to the archive, so a receipt is recognised
 * before a word of it is read.
 */
export function Paper({
  width,
  children,
  style,
  top = true,
}: {
  width: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Torn at the top as well. Off when something is attached there. */
  top?: boolean;
}) {
  return (
    <View style={{ width }}>
      {top && (
        <Svg width={width} height={TOOTH} style={styles.edge}>
          <Path d={torn(width, false)} fill={PAPER} />
        </Svg>
      )}
      <View style={[styles.sheet, style]}>{children}</View>
      <Svg width={width} height={TOOTH} style={styles.edgeUnder}>
        <Path d={torn(width, true)} fill={PAPER} />
      </Svg>
    </View>
  );
}

/** Whose groceries the sample is made of: places on the country's own shelf. */
const SAMPLE = [6, 0, 4, 10];

/**
 * The first run's receipt being read, on its own: what the camera is for, shown
 * at the moment the phone asks for it.
 *
 * One pass and it rests, prices lit. A loop would be a picture of waiting.
 */
export function SampleReceipt({ width, height }: { width: number; height: number }) {
  const { region } = useLocale();
  const still = useReducedMotion();
  const cast = useMemo(() => {
    const shelf = shelfFor(region);
    return SAMPLE.map((i) => shelf[i]);
  }, [region]);
  const paper = receiptPaper({ set: { x: 0, y: TOOTH, w: width, h: height - TOOTH * 2 }, tight: height < 260 }, cast);

  const scan = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    scan.value = withDelay(DURATION.travel, withTiming(1, { duration: DURATION.sweep }));
    return () => cancelAnimation(scan);
  }, [scan, still]);

  return (
    <View
      style={{ width, height }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Receipt paper={paper} cast={cast} scan={scan} />
      {cast.map((good, i) => {
        const at = paper.placeOf(i);
        return (
          <View key={good.slug} style={{ position: 'absolute', left: at.x - at.size / 2, top: at.y - at.size / 2 }}>
            <ItemPicture slug={good.slug} size={at.size} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * The three places a receipt can come from, each as a small picture of it: the
 * paper in a viewfinder, the paper in a photograph, the paper as a file.
 */
export function SourceArt({ source, size }: { source: ReceiptSource; size: number }) {
  const { colors, scheme } = useTheme();
  const ink = aisleTint(source === 'photos' ? 'dairy_eggs' : source === 'file' ? 'bakery' : 'fruit_veg', scheme).fg;

  // Everything below is in a 96 by 96 square.
  const lines = (x: number, y: number, w: number, n: number, gap: number) =>
    Array.from({ length: n }, (_, i) => [
      <Rect key={`a${i}`} x={x} y={y + i * gap} width={w * (0.5 - (i % 2) * 0.12)} height={3.4} rx={1.7} fill={FAINT} opacity={0.55} />,
      <Rect key={`b${i}`} x={x + w * 0.74} y={y + i * gap} width={w * 0.26} height={3.4} rx={1.7} fill={PRINT} />,
    ]);

  return (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      {source === 'camera' && (
        <>
          <Path d="M27 16l3.5-4 3.5 4 3.5-4 3.5 4 3.5-4 3.5 4 3.5-4 3.5 4 3.5-4 3.5 4 3.5-4 3.5 4V80l-3.5 4-3.5-4-3.5 4-3.5-4-3.5 4-3.5-4-3.5 4-3.5-4-3.5 4-3.5-4-3.5 4-3.5-4Z" fill={PAPER} />
          <Rect x={41} y={22} width={14} height={5} rx={2.5} fill={PRINT} />
          {lines(33, 35, 30, 4, 8)}
          <Rect x={33} y={69} width={30} height={5} rx={2.5} fill={PRINT} />
          <Path d="M12 26V16a6 6 0 0 1 6-6h9M84 26V16a6 6 0 0 0-6-6h-9M12 70v10a6 6 0 0 0 6 6h9M84 70v10a6 6 0 0 1-6 6h-9" stroke={ink} strokeWidth={4} strokeLinecap="round" fill="none" />
          <Rect x={14} y={52} width={68} height={3.4} rx={1.7} fill={colors.accent} />
        </>
      )}
      {source === 'photos' && (
        <>
          <Rect x={16} y={18} width={52} height={60} rx={5} fill={PAPER} opacity={0.6} transform="rotate(-9 42 48)" />
          <Rect x={28} y={16} width={54} height={64} rx={5} fill={PAPER} transform="rotate(5 55 48)" />
          <Rect x={33} y={21} width={44} height={46} rx={3} fill={ink} opacity={0.85} transform="rotate(5 55 48)" />
          <Path d="M44 27l3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3V61l-3 3-3-3-3 3-3-3-3 3-3-3-3 3-3-3Z" fill={PAPER} transform="rotate(5 55 48)" />
          {lines(48, 33, 16, 3, 7)}
        </>
      )}
      {source === 'file' && (
        <>
          <Path d="M26 10h30l16 16v54a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V16a6 6 0 0 1 6-6Z" fill={PAPER} />
          <Path d="M56 10l16 16H61a5 5 0 0 1-5-5Z" fill={ink} opacity={0.35} />
          {lines(28, 32, 34, 3, 8)}
          <Rect x={34} y={58} width={46} height={20} rx={5} fill={ink} />
          {/* P D F, drawn: a font in an SVG is a different font on each phone. */}
          <Path d="M43 73v-10h3.5a3 3 0 0 1 0 6H43M53.500 73v-10h2.500a5 5 0 0 1 0 10ZM66 73v-10h5.500M66 68h4.500" stroke={aisleTint('bakery', scheme).bg} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: PAPER },
  // Half a point of overlap: without it a hairline of the page shows between
  // the teeth and the sheet on a phone that rounds the other way.
  edge: { marginBottom: -0.5 },
  edgeUnder: { marginTop: -0.5 },
});
