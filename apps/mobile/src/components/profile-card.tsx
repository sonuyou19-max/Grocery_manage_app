import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { Slots } from '@/components/basket';
import { KorbMark } from '@/components/korb-mark';
import { initials, memberColors } from '@/components/member-avatars';
import { PressScale } from '@/components/press-scale';
import { haptics } from '@/lib/haptics';
import { BASKETS } from '@/lib/list-tint';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * You, as a customer card of Korb's own.
 *
 * The app keeps a wallet of other shops' cards; this is the one with your name
 * on it. The whole card is the button that changes the name, since the name is
 * the only thing on it that is yours to change.
 */
export function ProfileCard({
  id,
  name,
  email,
  width,
  onRename,
}: {
  id: string;
  /** Null for somebody who has never given one: the card then asks. */
  name: string | null;
  email: string;
  /** Of the card, for the row of slots along its edge. */
  width: number;
  onRename: () => void;
}) {
  const { scheme } = useTheme();
  const t = useT();
  const tint = BASKETS[scheme][0];
  const label = t('settings.yourName');
  return (
    <PressScale
      onPress={() => {
        haptics.tick();
        onRename();
      }}
      accessibilityRole="button"
      accessibilityLabel={name ? `${label}, ${name}. ${email}` : `${label}. ${email}`}
    >
      <LinearGradient
        colors={[tint.rim, tint.front]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.card}
      >
        <View style={styles.mark}>
          <KorbMark size={150} />
        </View>
        <Slots width={width} color={tint.slot} />
        <View style={styles.face}>
          <View style={styles.top}>
            <View style={[styles.who, { backgroundColor: memberColors([id]).get(id) }]}>
              {name ? (
                <Text style={styles.initials} maxFontSizeMultiplier={1.2}>
                  {initials(name)}
                </Text>
              ) : (
                <Ionicons name="person" size={24} color="#FFFFFF" />
              )}
            </View>
            <View style={styles.pencil}>
              <Ionicons name="pencil" size={17} color="#FFFFFF" />
            </View>
          </View>
          <View>
            <Text style={[type.h1, styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {name ?? label}
            </Text>
            <Text style={[type.sub, styles.white]} numberOfLines={1}>
              {email}
            </Text>
          </View>
        </View>
      </LinearGradient>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.lg, overflow: 'hidden' },
  mark: { position: 'absolute', right: -26, bottom: -30, opacity: 0.13 },
  face: { padding: spacing.lg, paddingTop: spacing.md, gap: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  who: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  pencil: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.24)',
  },
  white: { color: '#FFFFFF' },
});
