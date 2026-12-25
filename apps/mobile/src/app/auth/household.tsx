import { Ionicons } from '@expo/vector-icons';
import { useGoBack } from '@/lib/navigate';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { FormField, PrimaryButton } from '@/components/form';
import { memberColors } from '@/components/member-avatars';
import { MeshBackground } from '@/components/mesh-background';
import { NameTag } from '@/components/name-tag';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { ScreenNoticeView, useScreenNotice } from '@/components/screen-notice';
import { Segmented } from '@/components/segmented';
import { SharedBasket } from '@/components/shared-basket';
import { CODE_LENGTH, codeFrom } from '@/lib/invite';
import { useProfileName } from '@/lib/profile-name';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { useAuth } from '@/store/auth';
import { useHousehold } from '@/store/household';
import { useT } from '@/store/locale';
import { DISPLAY_FONT, radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Create a new household or join an existing one with an invite code.
 *
 * Your own name is *not* asked here. It's captured once at sign-up and reused,
 * because it's the same answer every time — creating five households used to
 * mean typing it five times. The field only reappears for an account that
 * predates that flow and has no name on record yet.
 */
export default function HouseholdSetupScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const { createHousehold, requestJoin, myName, household, households, setActiveHousehold } = useHousehold();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const { name: savedName, ready: nameReady, remember } = useProfileName();
  // A modal presentation: the root toast renders behind this screen and is
  // never seen while it is up. See components/screen-notice.
  const notice = useScreenNotice();
  const t = useT();

  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [displayName, setDisplayName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * The household a request has just been sent to, or null.
   *
   * A screen state rather than a toast-and-close, because the outcome of a
   * request is not immediate and the reader has to be told to expect that. A
   * toast over the dashboard would be gone in three seconds and would leave
   * somebody staring at a household they did not join, wondering whether it
   * worked.
   */
  const [sent, setSent] = useState<{ id: string | null; name: string } | null>(null);
  // The answer can arrive while this is still on screen: the owner is often
  // sitting next to the person who asked.
  const letIn = sent?.id != null && households.some((h) => h.id === sent.id);

  // On device first, then whatever the user's memberships already call them.
  const knownName = (savedName || myName || '').trim();
  // Only ask once storage has answered — otherwise the field flashes in and
  // out for the common case where we do know the name.
  const askName = nameReady && !knownName;
  const me = knownName || displayName.trim();
  const myId = user?.id ?? '';
  const myColor = memberColors([myId]).get(myId) ?? colors.accent;
  const basketW = Math.min(width - spacing.lg * 2, 420);

  const submit = async () => {
    if (busy) return;
    const finalName = knownName || displayName.trim();
    if (!finalName) {
      setError(t('auth.addYourName'));
      return;
    }
    setBusy(true);
    setError(null);
    const result =
      mode === 'create'
        ? await createHousehold(householdName, finalName)
        : await requestJoin(code, finalName);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    // A name typed here is still worth remembering, so the next household
    // doesn't ask again either.
    if (!knownName) await remember(finalName);

    /*
     * A REQUEST IS NOT A JOIN, and this screen must not pretend otherwise.
     *
     * Entering a code used to walk you straight in. It now asks, and until the
     * owner answers there is nothing to go to: RLS gives a pending requester no
     * household row, no lists and no members, so closing onto the dashboard
     * would show an empty app and read as everything having been lost.
     *
     * So the screen stays put and says what happened. The one exception is a
     * code for a household you are ALREADY in — nothing was asked of anybody
     * and the only sensible reading is "take me there".
     */
    if ('status' in result && result.status === 'pending') {
      setSent({ id: result.household?.id ?? null, name: result.household?.name ?? '' });
      return;
    }
    /**
     * Say that the switch happened.
     *
     * Creating or joining makes the new household active — which is right,
     * you almost always want to use the thing you just made — but this screen
     * closes straight onto the dashboard, so the lists you were looking at a
     * second ago are simply gone, replaced by an empty household you have not
     * been told you are now in. The switch was never the problem; doing it in
     * silence was, and it reads as the app losing your data rather than
     * showing you somewhere else.
     *
     * Fired BEFORE goBack(): the toast host lives at the root of the
     * tree, above every screen, so the message survives this modal closing
     * and lands over the dashboard it is describing.
     *
     * The name comes from THE ROW THE SERVER RETURNED, not from what was
     * typed. It used to come from the field, which made the message a claim
     * about a write rather than a report of one — and while the switch was
     * quietly being undone underneath it (see adoptHousehold), that claim was
     * simply false: the toast named a household the app was not in.
     *
     * It also fixes a join. There is nothing typed there — you enter a code,
     * not a name — so the only wording available was "you're now in your new
     * household", which is the app telling somebody where they are without
     * saying where that is. The RPC knew the name the whole time.
     *
     * The generic line survives for the case where the row came back without
     * one, which should not happen and is not worth an empty quotation mark on
     * screen if it does.
     */
    const name = result.household?.name?.trim();
    notice.show(
      name ? t('household.nowShoppingIn', { name }) : t('household.nowShoppingJoined'),
    );
    goBack();
  };

  /*
   * SENT, AND NOW YOU WAIT.
   *
   * A whole screen rather than a line under the form, because the form has
   * stopped being the point: there is nothing more to type and the next thing
   * that happens is somebody else's decision. Leaving the fields on screen
   * would invite a second attempt at a code that worked perfectly well.
   *
   * It says who has to act and roughly when — "when they approve it" rather
   * than a promise about how quickly — and it does not offer a cancel. Nothing
   * has been created that the person is stuck with: they close this and the
   * request sits there, and the place to withdraw it is beside the request
   * itself, on the screen that shows their pending asks.
   */
  if (sent != null) {
    return (
      <View style={styles.root}>
        <MeshBackground />
        <Safe style={styles.rootTransparent} edges={['top', 'bottom']}>
          <View style={styles.header}>
            <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.back')}>
              <Ionicons name="chevron-back" size={26} color={colors.ink} />
            </Pressable>
          </View>
          <View style={styles.body}>
            {/* Their basket, with your tag beside it and not on it yet. Then on it. */}
            <View style={styles.sent}>
              <SharedBasket own={false} width={Math.min(basketW, 260)} size={40}>
                {letIn ? (
                  <NameTag name={me} color={myColor} />
                ) : (
                  <View style={[styles.space, { borderColor: '#FFFFFF' }]} />
                )}
              </SharedBasket>
              {!letIn && (
                <View style={styles.sentTag}>
                  <NameTag name={me} color={myColor} />
                </View>
              )}
            </View>
            <Text style={[type.h1, { color: colors.ink }]} accessibilityLiveRegion="polite">
              {t(letIn ? 'join.letInTitle' : 'join.sentTitle')}
            </Text>
            <Text style={[type.bodyRegular, { color: colors.muted }]}>
              {letIn
                ? t('join.letInBody', { household: sent.name })
                : sent.name
                  ? t('join.sentBody', { name: sent.name })
                  : t('join.sentBodyGeneric')}
            </Text>
            <PrimaryButton
              label={t(letIn ? 'join.letInOpen' : 'common.done')}
              onPress={() => {
                // Another household is another set of lists: the app starts over on
                // Lists, this screen with it, and a back() has nowhere left to go.
                if (letIn && sent.id && sent.id !== household?.id) setActiveHousehold(sent.id);
                else goBack();
              }}
            />
          </View>
        </Safe>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.rootTransparent} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
        </View>

        {/* Scrollable so the submit button stays reachable on small screens
            once the keyboard has taken its share of the height. */}
        <ScrollView {...scrollIndicator} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={[type.h1, { color: colors.ink }]}>{t('auth.householdTitle')}</Text>
          <Segmented
            segments={[
              { key: 'create', label: t('auth.create') },
              { key: 'join', label: t('auth.join') },
            ]}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
          />

          {askName && (
            <FormField
              label={t('auth.yourName')}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder={t('auth.yourNamePlaceholder')}
              autoCapitalize="words"
            />
          )}

          {/* The answer is written on the thing it is for: a name on the front of
              the basket, a code on the tag that opens somebody else's. */}
          {mode === 'create' ? (
            <SharedBasket own={false} width={basketW} size={40}>
              <View style={styles.plate}>
                <Text style={[type.label, { color: FAINT }]}>{t('auth.householdName')}</Text>
                <TextInput
                  value={householdName}
                  onChangeText={setHouseholdName}
                  placeholder={t('auth.householdNamePlaceholder')}
                  placeholderTextColor={FAINT}
                  accessibilityLabel={t('auth.householdName')}
                  autoCapitalize="words"
                  returnKeyType="go"
                  onSubmitEditing={submit}
                  maxFontSizeMultiplier={1.2}
                  style={styles.plateInput}
                />
              </View>
              {me ? (
                <View style={styles.mine}>
                  <NameTag name={me} color={myColor} />
                </View>
              ) : null}
            </SharedBasket>
          ) : (
            <CodeTag code={code} onChange={(text) => setCode(codeFrom(text))} onSubmit={submit} />
          )}

          {error ? <Text style={[type.sub, { color: colors.crit }]}>{error}</Text> : null}

          <PrimaryButton
            label={mode === 'create' ? t('auth.createHousehold') : t('join.ask')}
            onPress={submit}
            loading={busy}
          />

          <Text style={[type.sub, { color: colors.muted }]}>
            {t('auth.householdIntro')}
            {knownName ? ` ${t('auth.joiningAs', { name: knownName })}` : ''}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
      </Safe>

      {/* Inside the screen, because this route is a modal presentation and the
          app's toast renders behind it. See components/screen-notice. */}
      <ScreenNoticeView notice={notice} />
    </View>
  );
}

/**
 * The yellow tag the other household read out, with a place for each letter.
 *
 * One field, laid over the boxes and invisible, rather than six: a code is
 * pasted at least as often as it is typed, and six fields each take one letter
 * of a paste.
 */
function CodeTag({
  code,
  onChange,
  onSubmit,
}: {
  code: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.tag, { backgroundColor: colors.yolk }]}>
      <View style={[styles.hole, { backgroundColor: colors.yolkInk }]} />
      <View style={styles.fill}>
        <Text style={[type.label, { color: colors.yolkInk }]}>{t('auth.inviteCode')}</Text>
        <View style={styles.boxes}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <View
              key={i}
              style={[
                styles.box,
                {
                  borderBottomColor: colors.yolkInk,
                  borderBottomWidth: focused && i === Math.min(code.length, CODE_LENGTH - 1) ? 4 : 1.5,
                },
              ]}
            >
              <Text style={[styles.letter, { color: colors.yolkInk }]} allowFontScaling={false}>
                {code[i] ?? ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <TextInput
        value={code}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={t('auth.inviteCode')}
        accessibilityHint={t('auth.inviteCodePlaceholder')}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        caretHidden
        returnKeyType="go"
        onSubmitEditing={onSubmit}
        style={styles.over}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sent: { alignSelf: 'center', alignItems: 'center' },
  sentTag: { marginTop: -spacing.lg, marginLeft: 150, maxWidth: 200 },
  space: { height: 40, width: 120, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', opacity: 0.7 },
  plate: {
    backgroundColor: PAPER,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  plateInput: { color: PRINT, fontFamily: DISPLAY_FONT, fontSize: 21, height: 44, padding: 0 },
  mine: { alignItems: 'flex-start' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: 18,
    paddingRight: spacing.lg,
    paddingVertical: spacing.lg,
    borderRadius: 14,
    borderTopLeftRadius: 46,
    borderBottomLeftRadius: 46,
  },
  hole: { width: 16, height: 16, borderRadius: 8, opacity: 0.6 },
  boxes: { flexDirection: 'row', gap: spacing.sm },
  box: { flex: 1, minWidth: 0, height: 50, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: DISPLAY_FONT, fontSize: 32, lineHeight: 40 },
  over: { ...StyleSheet.absoluteFill, color: 'transparent', opacity: 0.02, fontSize: 32 },
  root: { flex: 1 },
  rootTransparent: { flex: 1, backgroundColor: 'transparent' },
  fill: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg, marginTop: spacing.sm },
});
