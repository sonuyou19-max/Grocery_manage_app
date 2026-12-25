import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/form';
import { InviteTag } from '@/components/invite-tag';
import { JoinRequests } from '@/components/join-requests';
import { memberColors } from '@/components/member-avatars';
import { MeshBackground } from '@/components/mesh-background';
import { NameTag } from '@/components/name-tag';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { SharedBasket } from '@/components/shared-basket';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { haptics } from '@/lib/haptics';
import { inviteText } from '@/lib/invite';
import { useAuth } from '@/store/auth';
import { useHousehold, type Member } from '@/store/household';
import { useT } from '@/store/locale';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * One household: a basket with a name tag on it for everybody who shops into it,
 * and the tag that lets somebody else in. Rename it, take somebody off, leave.
 *
 * Lifted out of Settings when a user could hold several households — repeating
 * all of this inline per household made that screen unscannable.
 */
export default function HouseholdScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const basketW = Math.min(width - spacing.lg * 2, 440);
  const t = useT();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth();
  const {
    households,
    household: active,
    setActiveHousehold,
    membersOf,
    renameHousehold,
    leaveHousehold,
    removeMember,
  } = useHousehold();

  const household = households.find((h) => h.id === id);
  const [renaming, setRenaming] = useState(false);

  // The household can vanish while this screen is open — someone removed you, or
  // you just left it. Bail out rather than rendering an empty shell.
  if (!household) {
    return (
      <View style={styles.root}>
        <MeshBackground />
        <Safe style={styles.safe} edges={['top']}>
          <View style={styles.header}>
            <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.back')}>
              <Ionicons name="chevron-back" size={26} color={colors.ink} />
            </Pressable>
          </View>
          <Text style={[type.sub, styles.gone, { color: colors.muted }]}>
            {t('settings.householdGone')}
          </Text>
        </Safe>
      </View>
    );
  }

  const members = membersOf(household.id);
  const tints = memberColors(members.map((m) => m.user_id));
  const iAmOwner = members.find((m) => m.user_id === user?.id)?.role === 'owner';
  const isActive = active?.id === household.id;

  const submitRename = async (next: string) => {
    setRenaming(false);
    const { error } = await renameHousehold(household.id, next);
    if (error) Alert.alert(t('settings.renameFailTitle'), error);
  };

  const shareInvite = () => {
    haptics.tick();
    void Share.share({ message: inviteText(t, household) });
  };

  const confirmRemove = (member: Member) =>
    Alert.alert(
      t('settings.removeMemberTitle'),
      t('settings.removeMemberMessage', { name: member.display_name, household: household.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.remove'),
          style: 'destructive',
          onPress: async () => {
            const { error } = await removeMember(household.id, member.user_id);
            if (error) Alert.alert(t('settings.removeFailTitle'), error);
          },
        },
      ],
    );

  const confirmLeave = () => {
    const soleOwner = iAmOwner && members.filter((m) => m.role === 'owner').length === 1;
    const others = members.length > 1;
    const message = !others
      ? t('settings.leaveSolo')
      : soleOwner
        ? t('settings.leaveOwner')
        : t('settings.leaveMember');
    Alert.alert(t('settings.leaveHousehold'), message, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.leave'),
        style: 'destructive',
        onPress: async () => {
          const { error } = await leaveHousehold(household.id);
          if (error) {
            Alert.alert(t('settings.leaveFailTitle'), error);
            return;
          }
          // This household is gone; the provider promotes another (or falls back
          // to local lists), so there's nothing left to show here.
          goBack();
        },
      },
    ]);
  };

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxl }]}
          {...scrollIndicator}
        >
          <View>
            <View style={styles.titleRow}>
              <Text style={[type.display, styles.grow, { color: colors.ink }]}>{household.name}</Text>
              {iAmOwner && (
                <Pressable
                  onPress={() => setRenaming(true)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('settings.renameTitle')}
                  style={styles.rename}
                >
                  <Ionicons name="pencil-outline" size={22} color={colors.accent} />
                </Pressable>
              )}
            </View>
            <Text style={[type.sub, { color: colors.muted }]}>
              {t('household.sharedBy', { count: members.length })}
            </Text>
          </View>

          {/* The invitation goes out from this page, so the answer to it belongs
              here as much as on the dashboard. */}
          <JoinRequests householdId={household.id} />

          {/* Switching normally happens from the dashboard, but offering it here
              stops a household reached from Settings being a dead end. */}
          {!isActive && (
            <Pressable
              onPress={() => {
                haptics.tick();
                void setActiveHousehold(household.id);
              }}
              accessibilityRole="button"
              style={[styles.pill, { backgroundColor: colors.ink }]}
            >
              <Ionicons name="swap-horizontal" size={18} color={colors.bg} />
              <Text style={[type.body, styles.shrink, { color: colors.bg }]}>{t('settings.makeActive')}</Text>
            </Pressable>
          )}

          <View>
            <SharedBasket own={isActive} width={basketW} size={46}>
              <View style={styles.tags}>
                {members.map((m, i) => (
                  <NameTag
                    key={m.user_id}
                    order={i}
                    color={tints.get(m.user_id) ?? colors.accent}
                    name={m.display_name}
                    suffix={m.user_id === user?.id ? t('settings.you') : undefined}
                    note={m.role === 'owner' ? t('settings.owner') : undefined}
                    {...(iAmOwner && m.user_id !== user?.id && m.role !== 'owner'
                      ? {
                          onRemove: () => confirmRemove(m),
                          removeLabel: `${t('settings.remove')}: ${m.display_name}`,
                        }
                      : null)}
                  />
                ))}
              </View>
            </SharedBasket>
            <InviteTag code={household.invite_code} />
          </View>

          <PrimaryButton label={t('settings.inviteSomeone')} onPress={shareInvite} />

          {/* Quiet, and at the end: it asks before it does anything. */}
          <Pressable onPress={confirmLeave} accessibilityRole="button" style={styles.leave}>
            <Ionicons name="exit-outline" size={18} color={colors.muted} />
            <Text style={[type.body, { color: colors.muted }]}>{t('settings.leaveHousehold')}</Text>
          </Pressable>
        </ScrollView>
      </Safe>

      <TextPromptModal
        visible={renaming}
        title={t('settings.renameTitle')}
        placeholder={t('settings.householdNamePlaceholder')}
        confirmLabel={t('common.save')}
        initialValue={household.name}
        onCancel={() => setRenaming(false)}
        onSubmit={submitRename}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  rename: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.md },
  leave: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
  },
  gone: { textAlign: 'center', marginTop: spacing.xl },
});
