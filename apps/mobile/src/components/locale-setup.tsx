import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { flagFor, i18n, LANGUAGES, REGIONS, regionByCode } from '@/i18n';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

interface LocaleSetupProps {
  /** Called with the confirmed region + language codes. */
  onDone: (region: string, language: string) => void;
  /** When true, shows a back/close affordance (used from Settings). */
  onCancel?: () => void;
  /**
   * What's already set, when reopened from Settings. Without these the screen
   * would come up blank and in English for someone who chose Poland/Polish
   * months ago — a change screen has to start from the current answer.
   */
  initialRegion?: string | null;
  initialLanguage?: string;
}

/**
 * Where do you shop, and in which language — on one screen.
 *
 * This was two full-page steps, which made a thirty-second decision feel like a
 * form. The two choices are related (a country suggests a language) and both are
 * short, so they belong together: pick a country and the language list appears
 * beneath it, already set to the sensible default, needing a tap only to
 * override.
 *
 * Countries lead with their flag. It's the fastest thing to scan in a list of
 * twenty — you find 🇧🇪 before you read "Belgium" — and it works identically in
 * every UI language, which matters on the one screen shown before a language
 * exists.
 *
 * For changing it later, from Settings. The first time it is asked on the stage
 * (components/first-run), with the basket's price tag changing as you tap. It
 * reads strings straight from i18n with an explicit locale, because the language
 * being looked at here is not the app's until it is confirmed.
 */
export function LocaleSetup({
  onDone,
  onCancel,
  initialRegion = null,
  initialLanguage = 'en',
}: LocaleSetupProps) {
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const [region, setRegion] = useState<string | null>(initialRegion);
  const [language, setLanguage] = useState(initialLanguage);

  // Chrome follows the current best guess: English until a country is picked,
  // then the language being previewed. Choosing a country changes the words on
  // screen, which is itself the confirmation that the choice registered.
  // Options are forwarded, not applied afterwards. Doing `t(key).replace(...)`
  // is too late: i18n-js has already seen the unfilled %{placeholder} and
  // substituted its own "[missing … value]" marker, so the replace finds
  // nothing and the marker ships to the user.
  const t = (key: string, options?: Record<string, unknown>) =>
    i18n.t(key, { locale: region ? language : 'en', ...options });

  const pickRegion = (code: string) => {
    setRegion(code);
    setLanguage(regionByCode(code)?.suggestedLanguage ?? 'en');
  };

  const chosenRegion = region ? regionByCode(region) : null;

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.fill} edges={['top', 'bottom']}>
        <View style={styles.header}>
          {onCancel ? (
            <Pressable onPress={onCancel} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={26} color={colors.ink} />
            </Pressable>
          ) : (
            <View style={styles.spacer} />
          )}
        </View>

        <View style={styles.titleBlock}>
          <Text style={[type.h1, { color: colors.ink }]}>{t('setup.regionTitle')}</Text>
          <Text style={[type.bodyRegular, { color: colors.muted }]}>{t('setup.regionSubtitle')}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.list} {...scrollIndicator}>
          <View style={styles.section}>
            <Text style={[type.label, { color: colors.muted }]}>{t('setup.countryLabel')}</Text>
            <View style={styles.chips}>
              {REGIONS.map((r) => {
                const active = r.code === region;
                return (
                  <Pressable
                    key={r.code}
                    onPress={() => pickRegion(r.code)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? colors.accent : colors.line,
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                      },
                    ]}
                  >
                    <Text style={styles.flag}>{flagFor(r.code)}</Text>
                    <Text
                      style={[type.sub, { color: active ? colors.accent : colors.ink }]}
                      numberOfLines={1}
                    >
                      {r.endonym}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Only once a country is chosen: before that a language list is noise,
              and afterwards it arrives pre-answered. */}
          {region && (
            <Animated.View entering={FadeIn.duration(220)} style={styles.section}>
              <Text style={[type.label, { color: colors.muted }]}>{t('setup.languageLabel')}</Text>
              <View style={styles.chips}>
                {LANGUAGES.map((l) => {
                  const active = l.code === language;
                  return (
                    <Pressable
                      key={l.code}
                      onPress={() => setLanguage(l.code)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.line,
                          backgroundColor: active ? colors.accentSoft : colors.surface,
                        },
                      ]}
                    >
                      {/* The endonym, so you recognise your own language without
                          already reading the interface language. */}
                      <Text
                        style={[type.sub, { color: active ? colors.accent : colors.ink }]}
                        numberOfLines={1}
                      >
                        {l.endonym}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t('setup.currencyNote', { currency: chosenRegion?.currency ?? '' })}
              </Text>
            </Animated.View>
          )}
        </ScrollView>

        {region && (
          <Animated.View entering={FadeIn.duration(220)} style={styles.footer}>
            <Pressable
              onPress={() => onDone(region, language)}
              style={[styles.cta, { backgroundColor: colors.accent }]}
            >
              <Text style={[type.body, { color: colors.accentInk }]}>{t('common.continue')}</Text>
            </Pressable>
          </Animated.View>
        )}
      </Safe>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1, backgroundColor: 'transparent' },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, minHeight: 34 },
  spacer: { height: 26 },
  titleBlock: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs },
  list: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xxl },
  section: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    maxWidth: '100%',
  },
  // Emoji flags need a nudge up in size to read at chip scale.
  flag: { fontSize: 18 },
  footer: { padding: spacing.lg },
  cta: { height: 50, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
});
