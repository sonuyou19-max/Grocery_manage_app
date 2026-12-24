import { StyleSheet, Text, View } from 'react-native';

import { shopColors, storeInitials } from '@/lib/supermarkets';

/**
 * A store as its initials on its colour. Known chains use their brand colour, and
 * any other shop keeps a colour of its own (see shopColors).
 */
export function SupermarketBadge({ store, size = 22 }: { store: string; size?: number }) {
  const { bg, fg } = shopColors(store);

  return (
    <View
      style={[
        styles.badge,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
      ]}
    >
      <Text style={[styles.text, { color: fg, fontSize: size * 0.42 }]} numberOfLines={1}>
        {storeInitials(store)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '800' },
});
