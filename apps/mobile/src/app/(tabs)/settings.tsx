import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Modal, StyleSheet, Text, View } from 'react-native';

import { useReplayFirstRun } from '@/components/boot-gate';
import { Card } from '@/components/card';
import { LocaleSetup } from '@/components/locale-setup';
import { Pressable } from '@/components/pressable';
import { Screen } from '@/components/screen';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { languageByCode, regionByCode } from '@/i18n';
import { billingAvailable } from '@/lib/billing';
import { collectMyData, shareMyData } from '@/lib/export-data';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { outboxStatus } from '@/lib/outbox';
import { normalizeKey } from '@/lib/pantry-intel';
import { useAuth } from '@/store/auth';
import { useEntitlement } from '@/store/entitlement';
import { useGroceries } from '@/store/groceries';
import { HoldStill } from '@/store/hold-still';
import { useHousehold } from '@/store/household';
import { useLocale, useT } from '@/store/locale';
import { DEMO_KEYS, usePantryIntel } from '@/store/pantry-intel';
import { spacing, type, useTheme } from '@/theme';

export default function SettingsScreen() {
  return (
    <HoldStill>
      <Settings />
    </HoldStill>
  );
}

function Settings() {
  const { colors } = useTheme();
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
    const when = (at: number) => new Date(at).toLocaleDateString(language);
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
        { text: t('settings.signOut'), style: 'destructive', onPress: () => void signOut() },
      ],
    );

  const [deleting, setDeleting] = useState(false);

  // Permanent account + data deletion (GDPR erasure / App Store requirement).
  // Two-step confirm since it can't be undone and may delete a shared household.
  const confirmDeleteAccount = () => {
    // Warn about handover only if some household actually has other members.
    const others = households.some((h) => membersOf(h.id).length > 1);
    const detail = others
      ? t('settings.deleteDetailOwner')
      : t('settings.deleteDetailSolo');
    Alert.alert(t('settings.deleteAccountTitle'), t('settings.deleteCantUndo', { detail }), [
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
    <Screen title={t('settings.screenTitle')} subtitle={t('settings.screenSubtitle')}>
      {/* Account */}
      <Text style={[type.label, { color: colors.muted }]}>{t('settings.account')}</Text>
      {user ? (
        <Card>
          <View style={styles.row}>
            <Ionicons name="person-circle-outline" size={26} color={colors.accent} />
            <View style={styles.grow}>
              <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
                {user.email}
              </Text>
              <Text style={[type.sub, { color: colors.muted }]}>{t('settings.signedIn')}</Text>
            </View>
            <Pressable onPress={confirmSignOut} hitSlop={8}>
              <Text style={[type.body, { color: colors.crit }]}>{t('settings.signOut')}</Text>
            </Pressable>
          </View>
          {/* One name, shown in every household — and editable before you're in
              one, since it's asked for at sign-up and kept on the device until
              there's a membership row to carry it. */}
          {myName && (
            <>
              <View style={[styles.divider, { backgroundColor: colors.line }]} />
              <Pressable onPress={() => setRenamingSelf(true)} style={styles.row} hitSlop={6}>
                <Ionicons name="pencil-outline" size={22} color={colors.accent} />
                <Text style={[type.body, styles.grow, { color: colors.ink }]}>
                  {t('settings.yourName')}
                </Text>
                <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                  {myName}
                </Text>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </Pressable>
            </>
          )}
          <View style={[styles.divider, { backgroundColor: colors.line }]} />
          <Pressable
            onPress={confirmDeleteAccount}
            disabled={deleting}
            style={styles.row}
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={22} color={colors.crit} />
            <View style={styles.grow}>
              <Text style={[type.body, { color: colors.crit }]}>
                {deleting ? t('settings.deleting') : t('settings.deleteAccount')}
              </Text>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t('settings.deleteAccountHint')}
              </Text>
            </View>
          </Pressable>
        </Card>
      ) : (
        <Pressable dim={false} onPress={() => router.push('/auth/sign-in')}>
          <Card accented>
            <View style={styles.row}>
              <Ionicons name="log-in-outline" size={24} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>{t('settings.signInCta')}</Text>
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t('settings.signInHint')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </View>
          </Card>
        </Pressable>
      )}

      {/* Households — one row each, opening its own screen. Inlining every
          household's members + invite + leave made this screen unscannable. */}
      {user && (
        <>
          <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>
            {t('settings.households')}
          </Text>
          <Card>
            {households.map((h, i) => (
              <View key={h.id}>
                {i > 0 && <View style={[styles.divider, { backgroundColor: colors.line }]} />}
                <Pressable
                  onPress={() => router.push({ pathname: '/household/[id]', params: { id: h.id } })}
                  style={styles.row}
                >
                  <Ionicons name="home-outline" size={22} color={colors.accent} />
                  <View style={styles.grow}>
                    <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
                      {h.name}
                    </Text>
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {t('settings.memberCount', { count: membersOf(h.id).length })}
                    </Text>
                  </View>
                  {h.id === household?.id && (
                    <Text style={[type.label, { color: colors.accent }]}>
                      {t('settings.active')}
                    </Text>
                  )}
                  <Ionicons name="chevron-forward" size={20} color={colors.muted} />
                </Pressable>
              </View>
            ))}
            {households.length > 0 && (
              <View style={[styles.divider, { backgroundColor: colors.line }]} />
            )}
            <Pressable onPress={() => router.push('/auth/household')} style={styles.row}>
              <Ionicons name="add-circle-outline" size={22} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.accent }]}>
                  {t('settings.addHousehold')}
                </Text>
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t('settings.setUpHouseholdHint')}
                </Text>
              </View>
            </Pressable>
          </Card>
        </>
      )}

      {/* Korb Plus.
          Only for signed-in accounts, and only in a build that can actually
          take money — see billingAvailable(). The subtitle says which of the
          three states they are in, because "manage subscription" above a row
          that opens a purchase screen is the kind of small lie people notice. */}
      {user && billingAvailable() && (
        <>
          <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>
            {t('plus.title')}
          </Text>
          <Card>
            <Pressable onPress={() => router.push('/paywall')} style={styles.row} hitSlop={6}>
              <Ionicons name="add-circle-outline" size={22} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>
                  {entitled ? t('plus.active') : t('plus.title')}
                </Text>
                <Text style={[type.sub, { color: colors.muted }]}>{plusStatus}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          </Card>
        </>
      )}

      {/* Appearance */}
      <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>
        {t('settings.appearance')}
      </Text>
      <Card>
        <Text style={[type.body, { color: colors.ink }]}>{t('settings.appearanceTitle')}</Text>
        <Text style={[type.sub, { color: colors.muted }]}>
          {t('settings.appearanceHint')}
        </Text>
      </Card>

      {/* Region & language — changeable anytime; reuses the first-launch chooser. */}
      <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>
        {t('settings.localeSection')}
      </Text>
      <Card>
        <Pressable onPress={() => setLocaleOpen(true)} style={styles.row} hitSlop={6}>
          <Ionicons name="globe-outline" size={22} color={colors.accent} />
          <View style={styles.grow}>
            <Text style={[type.body, { color: colors.ink }]}>{t('settings.language')}</Text>
            <Text style={[type.sub, { color: colors.muted }]}>
              {(languageByCode(language)?.endonym ?? language) +
                ' · ' +
                (regionByCode(region)?.endonym ?? region)}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>
      </Card>

      {/* Legal — reachable in-app (store-review requirement); opens the hosted
          URL when one is configured, otherwise the bundled screen. */}
      <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>
        {t('settings.legal')}
      </Text>
      <Card>
        <Pressable onPress={() => openLegal('privacy')} style={styles.row} hitSlop={6}>
          <Ionicons name="shield-checkmark-outline" size={22} color={colors.accent} />
          <Text style={[type.body, styles.grow, { color: colors.ink }]}>{t('settings.privacy')}</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.line }]} />
        <Pressable onPress={() => openLegal('terms')} style={styles.row} hitSlop={6}>
          <Ionicons name="document-text-outline" size={22} color={colors.accent} />
          <Text style={[type.body, styles.grow, { color: colors.ink }]}>{t('settings.terms')}</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>
        <View style={[styles.divider, { backgroundColor: colors.line }]} />
        <Pressable
          onPress={() => void downloadMyData()}
          disabled={exporting}
          style={styles.row}
          hitSlop={6}
        >
          <Ionicons name="download-outline" size={22} color={colors.accent} />
          <View style={styles.grow}>
            <Text style={[type.body, { color: colors.ink }]}>{t('settings.exportData')}</Text>
            <Text style={[type.sub, { color: colors.muted }]}>
              {exporting ? t('settings.exporting') : t('settings.exportHint')}
            </Text>
          </View>
        </Pressable>
      </Card>
      {/* The set is CC0 and asks for nothing. Said anyway, because the pictures
          are generated: they show what kind of thing an item is, not the packet
          on the shelf. */}
      <Text style={[type.sub, { color: colors.muted }]}>{t('settings.pictures')}</Text>

      {/* Dev-only: load sample data to preview the Vibe Check without waiting days. */}
      {__DEV__ && (
        <>
          <Text style={[type.label, { color: colors.muted, marginTop: spacing.xs }]}>Developer</Text>
          <Pressable dim={false} onPress={previewVibeCheck}>
            <Card>
              <View style={styles.row}>
                <Ionicons name="flask-outline" size={22} color={colors.accent} />
                <Text style={[type.body, styles.grow, { color: colors.ink }]}>Preview one by one</Text>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </View>
            </Card>
          </Pressable>
          <Pressable dim={false} onPress={replayFirstRun}>
            <Card>
              <View style={styles.row}>
                <Ionicons name="book-outline" size={22} color={colors.accent} />
                <Text style={[type.body, styles.grow, { color: colors.ink }]}>Preview first run</Text>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </View>
            </Card>
          </Pressable>
        </>
      )}

      {/* Your own name. Household renaming moved to /household/[id]. */}
      <TextPromptModal
        visible={renamingSelf}
        title={t('settings.yourName')}
        placeholder={t('auth.yourNamePlaceholder')}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  divider: { height: 1, marginVertical: spacing.xs },
});
