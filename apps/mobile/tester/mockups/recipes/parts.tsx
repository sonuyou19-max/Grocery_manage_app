import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { ItemPicture } from '@/components/item-picture';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { PressScale } from '@/components/press-scale';
import { BASKETS } from '@/lib/list-tint';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { radii, spacing, type, useTheme } from '@/theme';

import type { Recipe } from './data';

export type Icon = ComponentProps<typeof Ionicons>['name'];
export const RULE = '#DCE3D6';
export const LEAF = '#22642F';

/** Three things from the recipe, pinned over the top edge of its card. */
export function Pins({ slugs, size, style }: { slugs: readonly string[]; size: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.pins, style]} pointerEvents="none">
      {slugs.map((slug, i) => (
        <View key={slug} style={{ marginLeft: i ? -size * 0.1 : 0, transform: [{ rotate: `${[-9, 7, -4][i]}deg` }] }}>
          <ItemPicture slug={slug} size={size} />
        </View>
      ))}
    </View>
  );
}

/** A card from the kitchen drawer: white in both themes, with a coloured top edge. */
export function PaperCard({ edge, style, inner, children }: PropsWithChildren<{ edge: string; style?: StyleProp<ViewStyle>; inner?: StyleProp<ViewStyle> }>) {
  return (
    <View style={[styles.paper, style]}>
      <View style={[styles.edge, { backgroundColor: edge }]} />
      <View style={[styles.fill, inner]}>{children}</View>
    </View>
  );
}

export function Meta({ icon, children, color = FAINT, size = 14 }: { icon: Icon; children: ReactNode; color?: string; size?: number }) {
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={size + 1} color={color} />
      <Text style={{ fontSize: size, color, fontWeight: '500' }}>{children}</Text>
    </View>
  );
}

export function SmallCard({ recipe, width, tilt = 0, big = false, onPress }: { recipe: Recipe; width: number; tilt?: number; big?: boolean; onPress: () => void }) {
  const { scheme } = useTheme();
  const pin = big ? 46 : 40;
  const ready = recipe.missing === 0;
  return (
    <PressScale onPress={onPress} accessibilityRole="button" style={{ width, paddingTop: pin * 0.55, transform: [{ rotate: `${tilt}deg` }] }}>
      <PaperCard edge={BASKETS[scheme][recipe.tint].rim} style={{ height: big ? 144 : 138 }} inner={styles.small}>
        <Text style={[type.h3, styles.smallName, { color: PRINT }]} numberOfLines={2}>{recipe.name}</Text>
        <View style={styles.smallMeta}>
          <Meta icon="people-outline" size={13}>{recipe.servings}</Meta>
          <Meta icon="time-outline" size={13}>{recipe.minutes} min</Meta>
        </View>
        <View style={styles.ruled} />
        <Meta icon={ready ? 'checkmark-circle' : 'basket-outline'} color={ready ? LEAF : PRINT} size={13}>
          {ready ? 'All at home' : `${recipe.missing} to buy`}
        </Meta>
      </PaperCard>
      <Pins slugs={recipe.pins} size={pin} />
    </PressScale>
  );
}

/** A page with an arrow back and room for a button under it. */
export function Page({ onBack, action, footer, children }: PropsWithChildren<{ onBack: () => void; action?: ReactNode; footer?: ReactNode }>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <MeshBackground />
      <View style={[styles.bar, { paddingTop: insets.top + spacing.xs }]}>
        <RoundButton icon="chevron-back" label="Back" onPress={onBack} color={colors.ink} />
        <View style={styles.fill} />
        {action}
      </View>
      {children}
      {footer && (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          {/* So a row slides out of sight behind the button instead of being cut. */}
          <LinearGradient pointerEvents="none" colors={[colors.bg + '00', colors.bg, colors.bg]} locations={[0, 0.42, 1]} style={StyleSheet.absoluteFill} />
          {footer}
        </View>
      )}
    </View>
  );
}

export function RoundButton({ icon, label, onPress, color, background }: { icon: Icon; label: string; onPress: () => void; color: string; background?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={[styles.round, { backgroundColor: background }]}>
      <Ionicons name={icon} size={24} color={color} />
    </Pressable>
  );
}

export function BigButton({ icon, children, onPress, color, ink, style }: { icon?: Icon; children: ReactNode; onPress: () => void; color: string; ink: string; style?: StyleProp<ViewStyle> }) {
  return (
    <PressScale onPress={onPress} accessibilityRole="button" style={[styles.big, { backgroundColor: color }, style]}>
      {icon && <Ionicons name={icon} size={21} color={ink} />}
      <Text style={[type.body, { color: ink }]}>{children}</Text>
    </PressScale>
  );
}

/** Text with the words between stars marked in the shelf-label yellow. */
export function Marked({ children, style }: { children: string; style: StyleProp<TextStyle> }) {
  return (
    <Text style={style}>
      {children.split('*').map((bit, i) => (i % 2 ? <Text key={i} style={styles.marker}>{bit}</Text> : bit))}
    </Text>
  );
}

/** An egg timer: a yellow disc that gets eaten away as the time runs. */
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
        {part > 0 && <Path d={`M ${r} ${r} L ${r} ${r - inner} A ${inner} ${inner} 0 ${a > Math.PI ? 1 : 0} 0 ${x} ${y} Z`} fill="#FFC93C" />}
        {Array.from({ length: 60 }, (_, i) => {
          const t = (i / 60) * Math.PI * 2;
          const long = i % 5 === 0;
          return (
            <Line key={i} x1={r + Math.sin(t) * (r - 1)} y1={r - Math.cos(t) * (r - 1)} x2={r + Math.sin(t) * (r - (long ? 10 : 6))} y2={r - Math.cos(t) * (r - (long ? 10 : 6))} stroke={PRINT} strokeOpacity={long ? 0.75 : 0.28} strokeWidth={long ? 2 : 1.4} strokeLinecap="round" />
          );
        })}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.middle]}>{children}</View>
    </View>
  );
}

const TABS: [Icon, string][] = [['basket', 'Lists'], ['file-tray-full-outline', 'Pantry'], ['trending-up-outline', 'Insights'], ['settings-outline', 'Settings']];

/** The app's tab bar, drawn only: the real one opens menus the mockup does not have. */
export function TabBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tab = ([icon, label]: [Icon, string], i: number) => (
    <View key={label} style={styles.tab}>
      <View style={[styles.tabIcon, i === 0 && { backgroundColor: colors.accentSoft }]}>
        <Ionicons name={icon} size={22} color={i === 0 ? colors.accent : colors.muted} />
      </View>
      <Text style={[styles.tabLabel, { color: i === 0 ? colors.accent : colors.muted }]}>{label}</Text>
    </View>
  );
  return (
    <View style={[styles.tabs, { bottom: insets.bottom + 12, backgroundColor: colors.overlaySolid, borderColor: colors.glassBorder }]} pointerEvents="none">
      {TABS.slice(0, 2).map(tab)}
      <View style={styles.tab} />
      {TABS.slice(2).map((t, i) => tab(t, i + 2))}
      <View style={[styles.ring, { left: (width - spacing.lg * 2) / 2 - 31, backgroundColor: colors.bg }]}>
        <View style={[styles.plus, { backgroundColor: colors.yolk }]}>
          <Ionicons name="add" size={30} color={colors.yolkInk} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  pins: { position: 'absolute', right: spacing.sm, top: 0, flexDirection: 'row' },
  paper: { backgroundColor: PAPER, borderRadius: radii.md, overflow: 'hidden', boxShadow: '0 5px 14px rgba(20,40,22,0.13)' },
  edge: { height: 6 },
  small: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  smallName: { marginTop: 'auto', marginHorizontal: 0 },
  smallMeta: { flexDirection: 'row', gap: spacing.md, marginTop: 5 },
  ruled: { height: 1, backgroundColor: RULE, marginVertical: 8, marginHorizontal: -spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, gap: spacing.xs },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: 36 },
  big: { minHeight: 56, borderRadius: radii.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  marker: { backgroundColor: 'rgba(255,201,60,0.55)', fontWeight: '700' },
  tabs: { position: 'absolute', left: spacing.lg, right: spacing.lg, height: 68, borderRadius: 30, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', boxShadow: '0 10px 18px rgba(8,19,11,0.22)' },
  tab: { flex: 1, alignItems: 'center' },
  tabIcon: { width: 58, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 12, fontWeight: '600', marginTop: 3 },
  ring: { position: 'absolute', top: -16, width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 14px rgba(58,42,0,0.28)' },
  plus: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
});
