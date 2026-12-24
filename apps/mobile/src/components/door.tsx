import type { ItemCategory } from '@korb/shared';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/press-scale';
import { aisleTint } from '@/lib/aisle';
import { haptics } from '@/lib/haptics';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * One way in, as a coloured tile with a picture of it: photograph the thing, pick
 * a picture of it, type it. `wide` is for the one most people take, on a row of its
 * own; the others stand side by side under it, in a DoorPair.
 */
export function Door({
  tint,
  title,
  hint,
  art,
  badge,
  wide = false,
  loading = false,
  onPress,
}: {
  tint: ItemCategory;
  title: string;
  hint: string;
  art: ReactNode;
  /** In the top corner, said before the tap: what this one takes. */
  badge?: ReactNode;
  wide?: boolean;
  loading?: boolean;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const aisle = aisleTint(tint, scheme);
  return (
    <PressScale
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      accessibilityLabel={`${title}. ${hint}`}
      style={[styles.door, wide ? styles.wide : styles.half, { backgroundColor: aisle.bg }]}
    >
      {loading ? <ActivityIndicator color={aisle.fg} /> : art}
      <View style={wide ? styles.grow : styles.under}>
        <Text style={[wide ? type.h2 : type.h3, { color: aisle.fg }]}>{title}</Text>
        <Text style={[type.sub, { color: colors.ink }]}>{hint}</Text>
      </View>
      {badge ? <View style={styles.badge}>{badge}</View> : null}
    </PressScale>
  );
}

export function DoorPair({ children }: { children: ReactNode }) {
  return <View style={styles.pair}>{children}</View>;
}

const styles = StyleSheet.create({
  door: { borderRadius: radii.lg, padding: spacing.md },
  wide: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pair: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1, flexBasis: 0, alignItems: 'center', gap: spacing.sm },
  under: { alignSelf: 'stretch', gap: 2 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  badge: { position: 'absolute', top: spacing.sm, right: spacing.sm },
});
