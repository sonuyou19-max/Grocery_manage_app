import { StyleSheet, View } from 'react-native';

import { AnimatedMoney } from '@/components/animated-money';
import { DISPLAY_FONT, useTheme } from '@/theme';

/**
 * A price, on the yellow card German supermarkets hang it on.
 *
 * Used for TOTALS only — one per list — so a yellow tag always answers "how much
 * is this shop?". Prices on individual rows stay plain text: a tag on every line
 * is a wall of yellow, and then none of them is the answer to anything.
 *
 * Tilted a couple of degrees because it is hung rather than printed. The tilt
 * is static, so there is nothing here for Reduce Motion to switch off.
 */
export function PriceTag({ cents, size = 24 }: { cents: number; size?: number }) {
  const { colors } = useTheme();
  const hole = Math.round(size * 0.29);
  return (
    <View style={[styles.tag, { backgroundColor: colors.yolk }]}>
      <View
        style={{
          width: hole,
          height: hole,
          borderRadius: hole / 2,
          backgroundColor: colors.yolkInk,
          opacity: 0.55,
        }}
      />
      <AnimatedMoney
        value={cents}
        style={{
          fontFamily: DISPLAY_FONT,
          fontWeight: 'normal',
          fontSize: size,
          color: colors.yolkInk,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 9,
    paddingRight: 11,
    paddingVertical: 5,
    borderRadius: 7,
    borderTopLeftRadius: 15,
    borderBottomLeftRadius: 15,
    transform: [{ rotate: '-2.5deg' }],
  },
});
