import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import { Children, isValidElement, type ComponentProps, type PropsWithChildren, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/card';
import { Pressable } from '@/components/pressable';
import { aisleTint } from '@/lib/aisle';
import { spacing, type, useTheme } from '@/theme';

const TILE = 38;

/**
 * One thing to look at or change, with its icon on a tile of its own colour so a
 * long page can be found by eye. Without `onPress` it only says something, and
 * draws no arrow.
 */
export function SettingRow({
  icon,
  tint,
  title,
  hint,
  under,
  danger = false,
  arrow = true,
  busy = false,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  tint: ItemCategory;
  title: string;
  hint?: string;
  /** Instead of a hint, when it takes more than words. Below the title and not
   *  beside it: a long name in Polish has no width to give away. */
  under?: ReactNode;
  /** The one thing that cannot be taken back. Nothing else on a page is red. */
  danger?: boolean;
  /** Off for a row that does something here and does not lead anywhere. */
  arrow?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const { colors, scheme } = useTheme();
  const tile = aisleTint(tint, scheme);
  const body = (
    <>
      <View style={[styles.tile, { backgroundColor: danger ? colors.crit + '1F' : tile.bg }]}>
        <Ionicons name={icon} size={20} color={danger ? colors.crit : tile.fg} />
      </View>
      <View style={styles.words}>
        <Text style={[type.body, { color: danger ? colors.crit : colors.ink }]}>{title}</Text>
        {hint ? <Text style={[type.sub, { color: colors.muted }]}>{hint}</Text> : null}
        {under}
      </View>
      {onPress && arrow ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      style={styles.row}
    >
      {body}
    </Pressable>
  );
}

/** A heading and the rows under it, with a line between each two. */
export function SettingGroup({ title, children }: PropsWithChildren<{ title: string }>) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[type.h3, { color: colors.ink }]}>
        {title}
      </Text>
      <Card style={styles.card}>
        {rows.map((row, i) => (
          <View key={row.key}>
            {i > 0 && <View style={[styles.line, { backgroundColor: colors.line }]} />}
            {row}
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm, marginTop: spacing.sm },
  card: { gap: 0, paddingVertical: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 58, paddingVertical: 9 },
  tile: { width: TILE, height: TILE, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
  // From under the words: the tiles then read as one column.
  line: { height: StyleSheet.hairlineWidth, marginLeft: TILE + spacing.md },
});
