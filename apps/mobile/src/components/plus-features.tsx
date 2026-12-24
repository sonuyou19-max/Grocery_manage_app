import { StyleSheet, Text, View } from 'react-native';

import { PlusArt } from '@/components/plus-art';
import { PLUS_ALSO, PLUS_PILLARS } from '@/lib/plus-pillars';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/**
 * What Plus does. The one description of it in the app, on the page that sells it.
 *
 * All of it on one page. It was three slides to swipe through, and two thirds of
 * what somebody is asked to pay for was behind a row of dots that few people
 * push at. Each part has a picture made of the app's own things in place of an
 * icon (components/plus-art).
 */
export function PlusFeatures() {
  const { colors } = useTheme();
  const t = useT();

  return (
    <View style={styles.all}>
      {PLUS_PILLARS.map((pillar) => (
        <View key={pillar.id} style={styles.pillar}>
          <View>
            <Text style={[type.h2, { color: colors.plusInk }]} accessibilityRole="header">
              {t(`plus.pillar.${pillar.id}Title`)}
            </Text>
            <Text style={[type.sub, { color: colors.muted }]}>{t(`plus.pillar.${pillar.id}Kicker`)}</Text>
          </View>
          {pillar.features.map((f) => (
            <View key={f.id} style={styles.feature}>
              <PlusArt id={f.id} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>{t(`plus.detail.${f.id}Title`)}</Text>
                <Text style={[type.sub, { color: colors.muted }]}>{t(`plus.detail.${f.id}Body`)}</Text>
              </View>
            </View>
          ))}
        </View>
      ))}

      {/* Said once, quietly, so "Plus has ten things" stays literally true on
          the screen where somebody decides to pay for them. */}
      <Text style={[type.sub, { color: colors.muted }]}>
        {t('plus.alsoIncluded', {
          list: PLUS_ALSO.map((f) => t(`plus.also.${f.id}`)).join(t('common.listJoin')),
        })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: spacing.xl, marginTop: spacing.md },
  pillar: { gap: spacing.lg },
  feature: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  grow: { flex: 1, minWidth: 0, gap: 2 },
});
