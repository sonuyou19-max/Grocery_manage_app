import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BasketIcon } from '@/components/basket-icon';
import { Card } from '@/components/card';
import { Pressable } from '@/components/pressable';
import { useToast } from '@/components/toast';
import { haptics } from '@/lib/haptics';
import { useGroceries } from '@/store/groceries';
import { useHousehold } from '@/store/household';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * Somebody said yes.
 *
 * PendingJoins says "waiting to be let in" and, once the answer is yes, simply
 * disappears. What was left was the person's own home, usually an empty one
 * made while signing in, with "No lists yet" on it. The list they had been
 * invited to was one tap away behind the small household name at the top, and
 * nothing said so.
 *
 * With nothing of their own to look at they are taken there. With lists of
 * their own they are asked, because moving somebody out of the shopping they
 * are looking at is worse than one more tap.
 *
 * A card and not a toast: the yes can arrive while the phone lies on the table,
 * and three seconds later nothing would explain why the lists have changed. It
 * goes when it is closed, or when they open one of the lists it is about.
 *
 * It lives on the Lists page and acts only while that page is the one in front,
 * so a yes never pulls a list out from under somebody who is reading it.
 */
export function LetIn() {
  const { colors } = useTheme();
  const { letInto, household, setActiveHousehold, enterLetIn, acknowledgeLetIn } = useHousehold();
  const { lists, known } = useGroceries();
  const { showToast } = useToast();
  const focused = useIsFocused();
  const t = useT();

  const home = letInto[0] ?? null;
  const id = home?.id ?? null;
  const there = id != null && id === household?.id;
  const move = id != null && !there && focused && known && lists.length === 0;

  useEffect(() => {
    if (id == null || !move) return;
    enterLetIn(id);
    haptics.success();
  }, [id, move, enterLetIn]);

  // Read, then left: they know.
  const read = useRef<string | null>(null);
  useEffect(() => {
    if (!there) return;
    if (!focused && read.current === id) acknowledgeLetIn(id);
    read.current = focused ? id : null;
  }, [id, there, focused, acknowledgeLetIn]);

  if (!home || move) return null;

  return (
    <Card>
      <View style={styles.row}>
        <BasketIcon listId={home.id} items={[]} />
        <View style={styles.grow}>
          <Text style={[type.h2, { color: colors.ink }]}>{t('join.letInTitle')}</Text>
          <Text style={[type.sub, { color: colors.muted }]}>
            {t('join.letInBody', { household: home.name })}
          </Text>
        </View>
        <Pressable
          onPress={() => acknowledgeLetIn(home.id)}
          accessibilityRole="button"
          accessibilityLabel={t(there ? 'common.close' : 'common.notNow')}
          hitSlop={8}
          style={styles.close}
        >
          <Ionicons name="close" size={18} color={colors.muted} />
        </Pressable>
      </View>
      {!there && (
        <Pressable
          onPress={() => {
            haptics.tick();
            setActiveHousehold(home.id);
            showToast(t('household.nowShoppingIn', { name: home.name }));
          }}
          accessibilityRole="button"
          style={[styles.open, { backgroundColor: colors.accent }]}
        >
          <Text style={[type.h3, { color: colors.accentInk }]}>{t('join.letInOpen')}</Text>
        </Pressable>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  close: { alignSelf: 'flex-start', padding: spacing.xs },
  open: {
    minHeight: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
});
