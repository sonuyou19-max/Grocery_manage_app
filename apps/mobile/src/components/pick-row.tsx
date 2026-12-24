import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { spacing, type, useTheme } from '@/theme';

/**
 * One product to take or leave, under the basket it falls into.
 *
 * Everything the AI found is confirmed with this row before any of it is
 * written: what came out of a recipe, and what came out of a sentence.
 */
export function PickRow({
  name,
  category,
  much,
  note,
  picked,
  onToggle,
}: {
  name: string;
  category: ItemCategory;
  much: string | null;
  /** Why it may not be needed. */
  note?: { icon: ComponentProps<typeof Ionicons>['name']; text: string; tone: 'accent' | 'warn' | 'muted' } | null;
  picked: boolean;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      style={[styles.row, { borderColor: colors.line }]}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: picked }}
      accessibilityLabel={[name, much, note?.text].filter(Boolean).join(', ')}
    >
      <View style={!picked && styles.out}>
        <ItemEmoji name={name} category={category} size={36} />
      </View>
      <View style={styles.grow}>
        <Text style={[type.body, { color: picked ? colors.ink : colors.muted }]} numberOfLines={2}>
          {name}
        </Text>
        {note && (
          <View style={styles.note}>
            <Ionicons name={note.icon} size={13} color={colors[note.tone]} />
            <Text style={[type.sub, styles.shrink, { color: colors[note.tone] }]}>{note.text}</Text>
          </View>
        )}
      </View>
      {much && <Text style={[type.sub, { color: colors.muted }]}>{much}</Text>}
      <View
        style={[
          styles.box,
          { borderColor: picked ? colors.accent : colors.line, backgroundColor: picked ? colors.accent : 'transparent' },
        ]}
      >
        {picked && <Ionicons name="checkmark" size={15} color={colors.accentInk} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  /** Not in the basket: still there to be put back. */
  out: { opacity: 0.35 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  box: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
