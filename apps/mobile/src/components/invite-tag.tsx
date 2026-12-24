import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Pressable } from '@/components/pressable';
import { haptics } from '@/lib/haptics';
import { useT } from '@/store/locale';
import { DISPLAY_FONT, spacing, type, useTheme } from '@/theme';

/** How long it says the code has been copied. */
const SAID_MS = 2200;
const STRING_H = 34;

/**
 * The invite code, on a big yellow tag tied to the basket it lets somebody into.
 *
 * Read out across a kitchen as often as it is sent, so it is as large as the tag
 * allows. A tap copies it.
 */
export function InviteTag({ code }: { code: string }) {
  const { colors } = useTheme();
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    haptics.tick();
    await Clipboard.setStringAsync(code);
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(t('household.copied'));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), SAID_MS);
  };

  return (
    <View>
      {/* The string, from under the basket to the hole. */}
      <Svg width={90} height={STRING_H + 34} style={styles.string} pointerEvents="none">
        <Path d={`M 78 0 C 74 ${STRING_H * 0.7}, 22 ${STRING_H * 0.4}, 25 ${STRING_H + 32}`} stroke={colors.muted} strokeWidth={2} fill="none" />
      </Svg>
      <Pressable
        onPress={copy}
        accessibilityRole="button"
        accessibilityLabel={`${t('auth.inviteCode')}: ${code.split('').join(' ')}`}
        accessibilityHint={t('household.copyHint')}
        style={[styles.tag, { backgroundColor: colors.yolk }]}
      >
        <View style={[styles.hole, { backgroundColor: colors.yolkInk }]} />
        <View style={styles.words}>
          <Text style={[type.label, { color: colors.yolkInk }]}>{t('auth.inviteCode')}</Text>
          <Text
            style={[styles.code, { color: colors.yolkInk }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.15}
          >
            {code}
          </Text>
        </View>
        <View style={styles.copy}>
          <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={22} color={colors.yolkInk} />
          <Text style={[type.label, { color: colors.yolkInk }]} numberOfLines={1}>
            {t(copied ? 'household.copied' : 'household.copy')}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  string: { position: 'absolute', left: 0, top: -spacing.xs, zIndex: 1 },
  tag: {
    marginTop: STRING_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: 18,
    paddingRight: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: 14,
    borderTopLeftRadius: 38,
    borderBottomLeftRadius: 38,
    transform: [{ rotate: '-1.2deg' }],
  },
  hole: { width: 15, height: 15, borderRadius: 8, opacity: 0.6 },
  words: { flex: 1, minWidth: 0 },
  code: { fontFamily: DISPLAY_FONT, fontSize: 42, lineHeight: 50, letterSpacing: 5 },
  copy: { alignItems: 'center', gap: 2, minWidth: 48 },
});
