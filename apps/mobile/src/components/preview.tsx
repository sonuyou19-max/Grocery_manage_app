import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/form';
import { haptics } from '@/lib/haptics';
import { useT } from '@/store/locale';
import { DISPLAY_FONT, radii, spacing, type, useTheme } from '@/theme';

/**
 * A tab before there is an account behind it: the thing itself, with samples on
 * it, and one invitation.
 *
 * This used to be the tab's contents under a blur with a padlock on top, which
 * is what a page looks like when it is keeping something from you. Nobody had
 * been refused anything; they had not arrived yet. So nothing is hidden now.
 *
 * Legible samples need one thing a blur did not: to be impossible to mistake for
 * the reader's own shopping. That is what the tag is for, and it is on every
 * scene rather than once on the page, because a scene is what gets looked at.
 */
export function Invitation({ title, body }: { title: string; body: string }) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <View style={[styles.invite, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text style={[type.h2, { color: colors.ink }]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.sub, { color: colors.muted }]}>{body}</Text>
      <View style={styles.button}>
        <PrimaryButton
          // The words the first run ends on, for the same step.
          label={t('firstRun.accountYes')}
          onPress={() => {
            haptics.tick();
            router.push('/auth/sign-in');
          }}
        />
      </View>
    </View>
  );
}

/** Hangs from the corner of anything invented. */
export function ExampleTag() {
  const { colors } = useTheme();
  const t = useT();
  return (
    <View style={[styles.tag, { backgroundColor: colors.ink }]}>
      <Text style={[styles.tagText, { color: colors.bg }]} maxFontSizeMultiplier={1.2}>
        {t('teaser.example')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  invite: { borderRadius: radii.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.xs },
  button: { marginTop: spacing.sm },
  tag: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, transform: [{ rotate: '-2.5deg' }] },
  tagText: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 14, lineHeight: 18 },
});
