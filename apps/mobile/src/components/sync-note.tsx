import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useToast } from '@/components/toast';
import { onOutbox, useOutboxStatus } from '@/lib/outbox';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/**
 * "Waiting for a connection. Your changes are saved on this phone."
 *
 * Nothing at all in the ordinary case: it appears once a change has gone unsent
 * for a few seconds and leaves by itself when everything has arrived. Muted
 * rather than a warning colour on purpose. Nothing is wrong and there is
 * nothing to do; the line exists so that someone standing in a shop with no
 * reception does not have to wonder.
 */
export function SyncNote({ onTint = false }: { onTint?: boolean }) {
  const { colors } = useTheme();
  const t = useT();
  const { waiting } = useOutboxStatus();
  if (!waiting) return null;
  const ink = onTint ? '#FFFFFF' : colors.muted;
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <Ionicons name="cloud-offline-outline" size={16} color={ink} style={styles.icon} />
      <Text style={[type.sub, styles.text, { color: ink }]}>{t('sync.waiting')}</Text>
    </View>
  );
}

/** Says so when the server turns a change down. Mounted once, under the toasts. */
export function SyncMessages() {
  const t = useT();
  const { showToast } = useToast();
  useEffect(
    () =>
      onOutbox((e) => {
        if (e.type === 'refused') showToast(t('sync.refused'));
      }),
    [showToast, t],
  );
  return null;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  // Level with the first line when the sentence takes two.
  icon: { marginTop: 2 },
  text: { flexShrink: 1 },
});
