import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import { StyleSheet, Text, View } from 'react-native';

import { aisleTint } from '@/lib/aisle';
import { categoryLabel } from '@/lib/categorize';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/**
 * The sign over an aisle: its name, in its colour. See lib/aisle.
 *
 * A heading to a screen reader, so a long list can be jumped through section by
 * section instead of being read out item by item to reach the bread.
 */
export function AisleSign({
  category,
  done = false,
}: {
  category: ItemCategory;
  /** Everything under it is in the basket: you can leave this aisle. */
  done?: boolean;
}) {
  const { scheme } = useTheme();
  const t = useT();
  const tint = aisleTint(category, scheme);
  return (
    <View style={[styles.sign, { backgroundColor: tint.bg }]}>
      <Text accessibilityRole="header" style={[type.h3, { color: tint.fg }]}>
        {categoryLabel(category, t)}
      </Text>
      {done && <Ionicons name="checkmark-sharp" size={17} color={tint.fg} />}
    </View>
  );
}

const styles = StyleSheet.create({
  sign: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
  },
});
