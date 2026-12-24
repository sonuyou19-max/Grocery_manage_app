import { LinearGradient } from 'expo-linear-gradient';
import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { CardCode } from '@/components/card-code';
import { ExampleTag } from '@/components/preview';
import type { Symbology } from '@/lib/barcode';
import { FAINT, PAPER } from '@/lib/receipt-paper';
import { chainsFor, shopColors, storeInitials, supermarketLabel } from '@/lib/supermarkets';
import { useLocale } from '@/store/locale';
import { DISPLAY_FONT, radii, spacing, type } from '@/theme';

/** Credit-card proportions, so it reads as a card at a glance. */
export const CARD_ASPECT = 1.6;

/**
 * Shift a hex colour towards black by `amount` (0–1); a negative amount
 * lightens it instead. Out-of-range channels clamp, so extremes stay valid.
 *
 * Card faces are a gradient of the shop's own colour rather than two picked
 * shades, so a new chain added to lib/supermarkets gets a correct-looking card
 * with only its one colour — no second colour to choose, and no chance of the
 * pair being chosen badly.
 */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.max(0, Math.min(255, Math.round(c * (1 - amount))));
  const rgb = (mix((n >> 16) & 0xff) << 16) | (mix((n >> 8) & 0xff) << 8) | mix(n & 0xff);
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

/** A shop's colour, with its initials printed across it as large as the card
 *  allows. Everything a card is made of sits on this. */
export function CardStock({ store, size, style, children }: PropsWithChildren<{ store: string; size: number; style?: ViewStyle }>) {
  const { bg, fg } = shopColors(store);
  return (
    <LinearGradient
      colors={[shade(bg, -0.06), bg, shade(bg, 0.24)]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.stock, style]}
    >
      <Text
        style={[styles.mark, { color: fg, fontSize: size, lineHeight: size * 1.1, right: -size * 0.08, bottom: -size * 0.3 }]}
        allowFontScaling={false}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {storeInitials(store)}
      </Text>
      {children}
    </LinearGradient>
  );
}

/** A whole card no bigger than a tile: to pick from, or to show what is meant. */
export function MiniCard({ store, width, blank = false }: { store: string; width: number; blank?: boolean }) {
  const { fg } = shopColors(store);
  return (
    <CardStock
      store={store}
      size={width * 0.56}
      style={{ width, height: Math.round(width / CARD_ASPECT), borderRadius: Math.max(8, width * 0.075), padding: width * 0.08 }}
    >
      {!blank && (
        <Text
          style={[styles.name, { color: fg, fontSize: Math.min(24, width * 0.125), lineHeight: Math.min(29, width * 0.155) }]}
          numberOfLines={2}
          maxFontSizeMultiplier={1.15}
        >
          {supermarketLabel(store) ?? store}
        </Text>
      )}
    </CardStock>
  );
}

/**
 * The card as it is held up at the till: the shop across the top and, under it,
 * nothing but white and the code, as large as the phone lets it be. White in dark
 * mode too, which is what a scanner reads.
 */
export function TillCard({
  store,
  symbology,
  value,
  width,
  children,
}: {
  store: string;
  symbology: Symbology;
  value: string;
  width: number;
  children?: ReactNode;
}) {
  const { fg } = shopColors(store);
  return (
    <View style={[styles.till, { width }]}>
      <CardStock store={store} size={120} style={styles.tillHead}>
        <Text style={[styles.name, styles.tillName, { color: fg }]} numberOfLines={2} maxFontSizeMultiplier={1.15}>
          {supermarketLabel(store) ?? store}
        </Text>
      </CardStock>
      <View style={styles.tillCode}>
        <CardCode symbology={symbology} value={value} width={width} height={150} large />
        {children}
      </View>
    </View>
  );
}

/** Three cards from the shops of this country, for a wallet with none in it. */
export function SampleCards({ width }: { width: number }) {
  const { region } = useLocale();
  const [first, second, third] = chainsFor(region).map((s) => s.id);
  const card = Math.min(width * 0.62, 240);
  const height = card / CARD_ASPECT;
  // Far enough apart for every name to be read over the card in front of it.
  const peek = card * 0.24;
  const lie = [
    { store: third, x: card * 0.1, turn: '6deg' },
    { store: second, x: -card * 0.09, turn: '-5deg' },
    { store: first, x: card * 0.03, turn: '1.5deg' },
  ];
  return (
    <View
      style={[styles.fan, { width, height: height + peek * 2 + 40 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {lie.map(({ store, x, turn }, i) => (
        <View
          key={store}
          style={[
            styles.fanned,
            { borderRadius: card * 0.075, top: 18 + peek * i, transform: [{ translateX: x }, { rotate: turn }] },
          ]}
        >
          <MiniCard store={store} width={card} />
        </View>
      ))}
      <View style={styles.example}>
        <ExampleTag />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stock: { overflow: 'hidden' },
  mark: { position: 'absolute', fontFamily: DISPLAY_FONT, opacity: 0.16 },
  name: { fontFamily: DISPLAY_FONT, fontWeight: 'normal' },
  till: { borderRadius: radii.lg, overflow: 'hidden', backgroundColor: PAPER },
  tillHead: { minHeight: 76, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  tillName: { fontSize: 26, lineHeight: 31, maxWidth: '82%' },
  tillCode: { alignItems: 'center', paddingVertical: spacing.md, gap: spacing.xs },
  fan: { alignSelf: 'center' },
  fanned: { position: 'absolute', alignSelf: 'center', shadowColor: '#000000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  example: { position: 'absolute', left: 0, top: 0 },
});

/** The line under the code. */
export function TillNote({ text, color = FAINT }: { text: string; color?: string }) {
  return <Text style={[type.sub, { color, textAlign: 'center', paddingHorizontal: spacing.lg }]}>{text}</Text>;
}
