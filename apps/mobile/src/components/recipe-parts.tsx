import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { ItemPicture } from '@/components/item-picture';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { PressScale } from '@/components/press-scale';
import { basketTint } from '@/lib/list-tint';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { pinsOf, timeWords, type Recipe } from '@/lib/recipe-book';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * What the recipe pages are made of: cards from a kitchen drawer. White in both
 * themes, like the receipts (lib/receipt-paper), with the colour of the card
 * along its top edge and three of the ingredients pinned over the corner.
 */
export type Icon = ComponentProps<typeof Ionicons>['name'];
/** On paper: the lines, and the green for what is done or can be pressed. */
export const RULE = '#DCE3D6';
export const LEAF = '#22642F';
/** The sticky note, and what is written on it. */
export const NOTE = '#FFD763';
export const NOTE_INK = '#1B1A0E';
export const YOLK = '#FFC93C';

/** Three things from the recipe, pinned over the top edge of its card. */
export function Pins({ slugs, size, style }: { slugs: readonly string[]; size: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.pins, style]}>
      {slugs.map((slug, i) => (
        <View key={slug} style={{ marginLeft: i ? -size * 0.1 : 0, transform: [{ rotate: `${[-9, 7, -4][i]}deg` }] }}>
          <ItemPicture slug={slug} size={size} />
        </View>
      ))}
    </View>
  );
}

export function PaperCard({
  edge,
  style,
  inner,
  children,
}: PropsWithChildren<{ edge: string; style?: StyleProp<ViewStyle>; inner?: StyleProp<ViewStyle> }>) {
  return (
    <View style={[styles.paper, style]}>
      <View style={[styles.edge, { backgroundColor: edge }]} />
      <View style={[styles.inner, inner]}>{children}</View>
    </View>
  );
}

export function Meta({
  icon,
  children,
  color = FAINT,
  size = 14,
}: {
  icon: Icon;
  children: ReactNode;
  color?: string;
  size?: number;
}) {
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={size + 1} color={color} />
      <Text style={[styles.metaText, { fontSize: size, color }]}>{children}</Text>
    </View>
  );
}

/** What stands under the line on a small card. */
export interface CardState {
  icon: Icon;
  text: string;
  /** Nothing left to buy. */
  ready: boolean;
}

export function SmallCard({
  recipe,
  state,
  width,
  tilt = 0,
  big = false,
  onPress,
}: {
  recipe: Recipe;
  state: CardState;
  width: number;
  tilt?: number;
  big?: boolean;
  onPress: () => void;
}) {
  const { scheme } = useTheme();
  const t = useT();
  const pin = big ? 46 : 40;
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      style={{ width, paddingTop: pin * 0.55, transform: [{ rotate: `${tilt}deg` }] }}
    >
      <PaperCard edge={basketTint(recipe.id, scheme).rim} style={{ minHeight: big ? 144 : 138 }} inner={styles.small}>
        <Text style={[type.h3, styles.smallName]} numberOfLines={2}>
          {recipe.name}
        </Text>
        {(recipe.servings != null || recipe.minutes != null) && (
          <View style={styles.smallMeta}>
            {recipe.servings != null && (
              <Meta icon="people-outline" size={13}>
                {recipe.servings}
              </Meta>
            )}
            {recipe.minutes != null && (
              <Meta icon="time-outline" size={13}>
                {timeWords(recipe.minutes, t)}
              </Meta>
            )}
          </View>
        )}
        <View style={styles.ruled} />
        <Meta icon={state.icon} color={state.ready ? LEAF : PRINT} size={13}>
          {state.text}
        </Meta>
      </PaperCard>
      <Pins slugs={pinsOf(recipe)} size={pin} />
    </PressScale>
  );
}

/**
 * A page with an arrow back, and a button that stays at the bottom.
 *
 * `paper` is for a page that is one long card. White paper cannot fade into a
 * dark page without turning grey, so it moves behind a window with the corners
 * of the card instead, and always ends the way it began.
 */
export function RecipePage({
  onBack,
  bar,
  footer,
  paper = false,
  children,
}: PropsWithChildren<{
  onBack: () => void;
  /** Beside the arrow, up to the right-hand edge. */
  bar?: ReactNode;
  footer?: ReactNode;
  paper?: boolean;
}>) {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <MeshBackground />
      <View style={[styles.bar, { paddingTop: insets.top + spacing.xs }]}>
        <RoundButton icon="chevron-back" label={t('common.back')} onPress={onBack} color={colors.ink} />
        {bar}
      </View>
      {paper ? <View style={styles.window}>{children}</View> : children}
      {footer && paper ? (
        <View style={[styles.below, { paddingBottom: insets.bottom + spacing.sm }]}>{footer}</View>
      ) : footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          {/* So a row slides out of sight behind the button instead of being cut. */}
          <LinearGradient
            colors={[colors.bg + '00', colors.bg, colors.bg]}
            locations={[0, 0.42, 1]}
            style={[StyleSheet.absoluteFill, styles.untouched]}
          />
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function RoundButton({
  icon,
  label,
  onPress,
  color,
  background,
}: {
  icon: Icon;
  label: string;
  onPress: () => void;
  color: string;
  background?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={[styles.round, { backgroundColor: background }]}
    >
      <Ionicons name={icon} size={24} color={color} />
    </Pressable>
  );
}

export function BigButton({
  icon,
  children,
  onPress,
  color,
  ink,
  disabled = false,
  style,
}: {
  icon?: Icon;
  children: ReactNode;
  onPress: () => void;
  color: string;
  ink: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[styles.big, { backgroundColor: color, opacity: disabled ? 0.5 : 1 }, style]}
    >
      {icon && <Ionicons name={icon} size={21} color={ink} />}
      <Text style={[type.body, styles.bigText, { color: ink }]}>{children}</Text>
    </PressScale>
  );
}

/** An egg timer: a yellow disc that is eaten away as the time runs. */
export function Dial({ size, part, children }: PropsWithChildren<{ size: number; part: number }>) {
  const r = size / 2;
  const inner = r - 13;
  const a = Math.min(0.9999, Math.max(0, part)) * Math.PI * 2;
  const x = r - inner * Math.sin(a);
  const y = r - inner * Math.cos(a);
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={r} cy={r} r={inner} fill="#F4F1DF" />
        {part > 0 && (
          <Path
            d={`M ${r} ${r} L ${r} ${r - inner} A ${inner} ${inner} 0 ${a > Math.PI ? 1 : 0} 0 ${x} ${y} Z`}
            fill={YOLK}
          />
        )}
        {TICKS.map(([sin, cos, long], i) => {
          const from = r - (long ? 10 : 6);
          return (
            <Line
              key={i}
              x1={r + sin * (r - 1)}
              y1={r - cos * (r - 1)}
              x2={r + sin * from}
              y2={r - cos * from}
              stroke={PRINT}
              strokeOpacity={long ? 0.75 : 0.28}
              strokeWidth={long ? 2 : 1.4}
              strokeLinecap="round"
            />
          );
        })}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.middle]}>{children}</View>
    </View>
  );
}

const TICKS = Array.from({ length: 60 }, (_, i): [number, number, boolean] => {
  const turn = (i / 60) * Math.PI * 2;
  return [Math.sin(turn), Math.cos(turn), i % 5 === 0];
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  untouched: { pointerEvents: 'none' },
  pins: { position: 'absolute', right: spacing.sm, top: 0, flexDirection: 'row', pointerEvents: 'none' },
  paper: {
    backgroundColor: PAPER,
    borderRadius: radii.md,
    overflow: 'hidden',
    boxShadow: '0 5px 14px rgba(20,40,22,0.13)',
  },
  edge: { height: 6 },
  inner: { flexGrow: 1 },
  small: { paddingHorizontal: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.md },
  smallName: { color: PRINT, marginTop: 'auto' },
  smallMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, marginTop: 5 },
  ruled: { height: 1, backgroundColor: RULE, marginVertical: 8, marginHorizontal: -spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontWeight: '500', flexShrink: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, gap: spacing.xs, minHeight: 48 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  window: { flex: 1, marginHorizontal: spacing.md, borderRadius: radii.md, overflow: 'hidden' },
  below: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: 36 },
  big: {
    minHeight: 56,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  bigText: { flexShrink: 1, textAlign: 'center' },
});
