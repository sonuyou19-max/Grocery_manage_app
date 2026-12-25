import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Modal, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAskAi } from '@/components/ai-question';
import { useReplayFirstRun } from '@/components/boot-gate';
import { useAiConsent } from '@/lib/ai-consent';
import { LocaleSetup } from '@/components/locale-setup';
import { MemberAvatars } from '@/components/member-avatars';
import { Pressable } from '@/components/pressable';
import { ProfileCard } from '@/components/profile-card';
import { Screen } from '@/components/screen';
import { SettingGroup, SettingRow } from '@/components/setting-row';
import { SharedBasket } from '@/components/shared-basket';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { languageByCode, regionByCode } from '@/i18n';
import { billingAvailable } from '@/lib/billing';
import { householdsAfterDeletion } from '@/lib/delete-warning';
import { collectMyData, shareMyData } from '@/lib/export-data';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { outboxStatus } from '@/lib/outbox';
import { normalizeKey } from '@/lib/pantry-intel';
import { useAuth } from '@/store/auth';
import { useEntitlement } from '@/store/entitlement';
import { useGroceries } from '@/store/groceries';
import { HoldStill } from '@/store/hold-still';
import { useHousehold } from '@/store/household';
import { useLocale } from '@/store/locale';
import { DEMO_KEYS, usePantryIntel } from '@/store/pantry-intel';
import { radii, spacing, type, useTheme } from '@/theme';

export default function SettingsScreen() {
  return (
    <HoldStill>
      <Settings />
    </HoldStill>
  );
}

function Settings() {
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const { user, signOut, deleteAccount } = useAuth();
  const { entitled, trialEndsAt, subscribedUntil } = useEntitlement();
  const { households, household, membersOf, myName, setDisplayName } = useHousehold();
  const { seedDemo } = usePantryIntel();
  const { lists, deleteItem } = useGroceries();
  const { region, language, setLocale, t } = useLocale();
  const replayFirstRun = useReplayFirstRun();
  const [localeOpen, setLocaleOpen] = useState(false);

  /**
   * One line describing where this account stands with Plus.
   *
   * Three states, and they are genuinely different: paying (renews on a date),
   * inside the free month (ends on a date, and nothing will be charged), or
   * neither. The middle one is the one worth being precise about — somebody
   * who thinks a trial is a subscription gets an unpleasant surprise either
   * when it ends or when they discover it never started.
   */
  const plusStatus = (() => {
    // The month as a word: 7/12 is July to some and December to others.
    const when = (at: number) =>
      new Date(at).toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' });
    if (subscribedUntil && subscribedUntil > Date.now()) {
      return t('plus.renewsOn', { date: when(subscribedUntil) });
    }
    if (entitled && trialEndsAt && trialEndsAt > Date.now()) {
      return t('plus.trialUntil', { date: when(trialEndsAt) });
    }
    return t('plus.notActive');
  })();

  // Dev preview: clear any prior sample items off lists so the deck refills,
  // then reseed and open the Vibe Check. (No-op cost in production — hidden.)
  const previewVibeCheck = () => {
    for (const list of lists) {
      for (const it of list.items) {
        if (DEMO_KEYS.includes(normalizeKey(it.name))) deleteItem(list.id, it.id);
      }
    }
    seedDemo();
    router.push('/vibe-check');
  };

  // Your own name — one name, shown in every household, so this edits them all.
  const [renamingSelf, setRenamingSelf] = useState(false);

  // setDisplayName writes both copies — the memberships and the on-device one.
  // Doing the local write here as well used to be necessary and is now the kind
  // of duplication that drifts.
  const submitOwnName = async (next: string) => {
    setRenamingSelf(false);
    const { error } = await setDisplayName(next);
    if (error) Alert.alert(t('settings.renameFailTitle'), error);
  };

  const confirmSignOut = () =>
    Alert.alert(
      t('settings.signOut'),
      outboxStatus().count > 0
        ? t('sync.signOutWarning')
        : t(households.length > 0 ? 'settings.signOutMessage' : 'settings.signOutMessagePhoneOnly'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.signOut'),
          // Red only when something not sent yet would be lost.
          style: outboxStatus().count > 0 ? 'destructive' : 'default',
          onPress: () => void signOut(),
        },
      ],
    );

  const [deleting, setDeleting] = useState(false);

  // Permanent account + data deletion (GDPR erasure / App Store requirement).
  // Two-step confirm since it can't be undone. The first step names every
  // household that goes and every one that stays: see lib/delete-warning.
  const confirmDeleteAccount = () => {
    const { gone, kept, unsure, handover } = householdsAfterDeletion(households, membersOf, user?.id ?? '');
    const block = (title: string, names: string[]) =>
      names.length > 0 ? [title, ...names.map((name) => `• ${name}`)].join('\n') : null;
    const message = [
      block(t('settings.deleteGone'), gone.map((h) => h.name)),
      block(t('settings.deleteUnsure'), unsure.map((h) => h.name)),
      // The count tells two households called "Home" apart.
      block(
        t('settings.deleteKept'),
        kept.map((h) => `${h.name} (${t('settings.memberCount', { count: membersOf(h.id).length })})`),
      ),
      handover ? t('settings.deleteHandover') : null,
      t('settings.deleteCantUndo'),
    ]
      .filter(Boolean)
      .join('\n\n');
    Alert.alert(t('settings.deleteAccountTitle'), message, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.delete'),
        style: 'destructive',
        onPress: () =>
          Alert.alert(t('settings.areYouSure'), t('settings.deleteFinal'), [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('settings.deleteAccount'),
              style: 'destructive',
              onPress: async () => {
                setDeleting(true);
                const { error } = await deleteAccount();
                setDeleting(false);
                if (error) Alert.alert(t('settings.deleteFailTitle'), error);
              },
            },
          ]),
      },
    ]);
  };

  const ai = useAiConsent();
  const askAi = useAskAi();
  const [exporting, setExporting] = useState(false);
  const downloadMyData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await shareMyData(await collectMyData(user, t('settings.exportAbout')), t('settings.exportData'));
    } catch {
      Alert.alert(t('settings.exportFailTitle'), t('settings.exportFail'));
    } finally {
      setExporting(false);
    }
  };

  const openLegal = (doc: 'privacy' | 'terms') => {
    const url = doc === 'privacy' ? PRIVACY_URL : TERMS_URL;
    if (url) void Linking.openURL(url);
    else router.push({ pathname: '/legal', params: { doc } });
  };

  return (
    <Screen title={t('settings.screenTitle')}>
      {user ? (
        <ProfileCard
          id={user.id}
          name={myName}
          email={user.email ?? ''}
          width={width - spacing.lg * 2}
          onRename={() => setRenamingSelf(true)}
        />
      ) : (
        // What is on this phone's lists, in the one basket signing in shares.
        <SharedBasket own width={width - spacing.lg * 2} size={52}>
          <Text style={[type.h2, styles.white]}>{t('settings.signInCta')}</Text>
          <Text style={[type.sub, styles.white]}>{t('settings.signInHint')}</Text>
          <Pressable
            onPress={() => router.push('/auth/sign-in')}
            accessibilityRole="button"
            style={[styles.signIn, { backgroundColor: colors.yolk }]}
          >
            <Text style={[type.body, { color: colors.yolkInk }]}>{t('cards.signInCta')}</Text>
          </Pressable>
        </SharedBasket>
      )}

      {/* One row each, opening its own screen. Everybody's names, the invite and
          leaving all live there. */}
      {user && (
        <SettingGroup title={t('settings.households')}>
          {households.map((h) => {
            const members = membersOf(h.id);
            return (
              <SettingRow
                key={h.id}
                icon="home"
                tint="fruit_veg"
                title={h.name}
                under={
                  <View style={styles.home}>
                    <MemberAvatars
                      size={24}
                      members={members.map((m) => ({ id: m.user_id, displayName: m.display_name }))}
                    />
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {t('settings.memberCount', { count: members.length })}
                    </Text>
                    {h.id === household?.id && households.length > 1 && (
                      <Text style={[type.label, { color: colors.accent }]}>{t('settings.active')}</Text>
                    )}
                  </View>
                }
                onPress={() => router.push({ pathname: '/household/[id]', params: { id: h.id } })}
              />
            );
          })}
          <SettingRow
            icon="add"
            tint="bakery"
            title={t('settings.addHousehold')}
            hint={t('settings.setUpHouseholdHint')}
            onPress={() => router.push('/auth/household')}
          />
        </SettingGroup>
      )}

      {/* Korb Plus, only in a build that can actually take money: see
          billingAvailable(). The hint says which of the three states this is,
          because "manage subscription" over a page that sells one is the kind of
          small lie people notice. */}
      {user && billingAvailable() && (
        <SettingGroup title={t('plus.title')}>
          <SettingRow
            icon="sparkles"
            tint="drinks"
            title={entitled ? t('plus.active') : t('plus.title')}
            hint={plusStatus}
            onPress={() => router.push('/paywall')}
          />
        </SettingGroup>
      )}

      <SettingGroup title={t('settings.app')}>
        {/* The first launch's chooser, full screen. */}
        <SettingRow
          icon="globe"
          tint="dairy_eggs"
          title={t('settings.localeSection')}
          hint={`${languageByCode(language)?.endonym ?? language}, ${regionByCode(region)?.endonym ?? region}`}
          onPress={() => setLocaleOpen(true)}
        />
        <SettingRow
          icon={scheme === 'dark' ? 'moon' : 'sunny'}
          tint="bakery"
          title={t('settings.appearanceTitle')}
          hint={t('settings.appearanceHint')}
        />
        <SettingRow
          icon="sparkles"
          tint="frozen"
          title={t('ai.setting')}
          hint={t(ai === 'yes' ? 'ai.on' : ai === 'no' ? 'ai.off' : 'ai.asks')}
          onPress={askAi.show}
        />
      </SettingGroup>

      {/* Reachable in the app, as the stores ask. Opens the hosted page when one
          is configured and the bundled one otherwise. */}
      <SettingGroup title={t('settings.legal')}>
        <SettingRow
          icon="shield-checkmark"
          tint="household"
          title={t('settings.privacy')}
          onPress={() => openLegal('privacy')}
        />
        <SettingRow
          icon="document-text"
          tint="other"
          title={t('settings.terms')}
          onPress={() => openLegal('terms')}
        />
      </SettingGroup>
      {/* The set is CC0 and asks for nothing. Said anyway, because the pictures
          are generated: they show what kind of thing an item is, not the packet
          on the shelf. */}
      <Text style={[type.sub, { color: colors.muted }]}>{t('settings.pictures')}</Text>

      {/* Dev-only: sample data for the Vibe Check, and the first launch again. */}
      {__DEV__ && (
        <SettingGroup title="Developer">
          <SettingRow icon="flask" tint="frozen" title="Preview one by one" onPress={previewVibeCheck} />
          <SettingRow icon="book" tint="frozen" title="Preview first run" onPress={replayFirstRun} />
        </SettingGroup>
      )}

      {/* Last, and in this order: what you may take with you, leaving, and what
          cannot be undone. They used to be the first thing on the page. */}
      <SettingGroup title={t('settings.account')}>
        <SettingRow
          icon="download"
          tint="dairy_eggs"
          title={t('settings.exportData')}
          hint={exporting ? t('settings.exporting') : t('settings.exportHint')}
          arrow={false}
          busy={exporting}
          onPress={() => void downloadMyData()}
        />
        {user && (
          <SettingRow
            icon="log-out"
            tint="other"
            title={t('settings.signOut')}
            arrow={false}
            onPress={confirmSignOut}
          />
        )}
        {user && (
          <SettingRow
            icon="trash"
            tint="other"
            danger
            title={deleting ? t('settings.deleting') : t('settings.deleteAccount')}
            hint={t('settings.deleteAccountHint')}
            arrow={false}
            busy={deleting}
            onPress={confirmDeleteAccount}
          />
        )}
      </SettingGroup>

      {askAi.question}

      {/* Your own name. Household renaming moved to /household/[id]. */}
      <TextPromptModal
        visible={renamingSelf}
        title={t('settings.yourName')}
        placeholder={t('auth.yourNamePlaceholder')}
        initialValue={myName ?? undefined}
        confirmLabel={t('common.save')}
        onCancel={() => setRenamingSelf(false)}
        onSubmit={submitOwnName}
      />

      {/* Change region + language — reuses the first-launch chooser full-screen. */}
      <Modal
        visible={localeOpen}
        animationType="slide"
        onRequestClose={() => setLocaleOpen(false)}
      >
        <LocaleSetup
          initialRegion={region}
          initialLanguage={language}
          onCancel={() => setLocaleOpen(false)}
          onDone={(r, l) => {
            setLocale(r, l);
            setLocaleOpen(false);
          }}
        />
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  white: { color: '#FFFFFF' },
  home: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2, paddingTop: 3 },
  signIn: { alignSelf: 'flex-start', borderRadius: radii.pill, paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
});
