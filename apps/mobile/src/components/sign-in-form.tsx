import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { FormField, PrimaryButton } from '@/components/form';
import { Pressable } from '@/components/pressable';
import { captureException } from '@/lib/monitoring';
import { isReviewer } from '@/lib/review-access';
import { readProfileName, useProfileName, writeProfileName } from '@/lib/profile-name';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { useHousehold } from '@/store/household';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/**
 * Passwordless sign-in: enter an email, receive a 6-digit code, verify it,
 * and — the first time — say what you'd like to be called. The same flow
 * creates an account on first use, so there's no separate sign-up — and no
 * password to manage. Requires a working email sender configured in Supabase
 * (Auth → SMTP).
 *
 * The name step is here rather than on the household screen because it's a fact
 * about *you*: asked once at sign-up, it's reused for every household you go on
 * to create or join. Someone signing back in already has a name, so the step
 * skips itself entirely.
 *
 * A hook and a form rather than a screen, because it is met in two places: from
 * Settings, on its own page (app/auth/sign-in), and at the end of the first run,
 * where it opens on the same stage under the same basket. Opening a page there
 * was one of the cuts the first run was full of.
 */
export function useSignIn(onDone: () => void) {
  const { sendCode, verifyCode } = useAuth();
  const { households, createHousehold, setDisplayName } = useHousehold();
  const { remember } = useProfileName();
  const t = useT();

  const [phase, setPhase] = useState<'email' | 'code' | 'name'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const requestCode = async () => {
    if (!email.includes('@')) {
      setError(t('auth.invalidEmail'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await sendCode(email);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setNotice(isReviewer(email) ? null : t('auth.codeSent', { email: email.trim() }));
    setCode('');
    setPhase('code');
  };

  const verify = async () => {
    if (busy) return;
    if (code.trim().length < 6) {
      setError(t('auth.enterCode'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err, userId } = await verifyCode(email, code);
    if (err) {
      setBusy(false);
      setError(err);
      return;
    }
    // Do we already know this person? Two places to look, cheapest first: the
    // name they gave on this device, then the one their memberships carry (a
    // returning user on a new phone). Only ask when both come up empty.
    let known = userId ? await readProfileName(userId) : '';
    if (!known) {
      const { data } = await supabase
        .from('household_members')
        .select('display_name')
        .limit(1);
      known = (data?.[0]?.display_name ?? '').trim();
      if (known && userId) await writeProfileName(userId, known);
    }
    setBusy(false);
    if (known) {
      onDone();
      return;
    }
    setError(null);
    setPhase('name');
  };

  const submitName = async () => {
    // The keyboard's own Done key gets here too, while the button is busy.
    if (busy) return;
    const clean = name.trim();
    if (!clean) {
      setError(t('auth.addYourName'));
      return;
    }
    setBusy(true);
    setError(null);
    await remember(clean);
    // Push it to any memberships too. A brand-new account has none, in which
    // case this updates nothing and that's fine — the local copy is what the
    // household screen reads, and joining later carries the name along. A
    // failure here is not worth blocking sign-in over.
    await setDisplayName(clean);

    // Every account gets a household, immediately and without being asked.
    //
    // Nothing in the app is stored in the cloud except inside one, so signing
    // in without a household used to leave people in a state where the app
    // looked signed-in and quietly saved nothing. And "create a household" is
    // jargon to someone who just wants their shopping backed up — a solo
    // shopper should never have to name a thing they did not know they needed.
    // Sharing it with anyone comes later, from Settings, with an invite code.
    //
    // Only when they have none: a returning user signing in on a new phone
    // already has theirs, and a second empty one would be clutter.
    if (households.length === 0) {
      const { error: householdError } = await createHousehold(
        t('household.defaultName', { name: clean }),
        clean,
      );
      // Not fatal. They are signed in either way, and the household screen in
      // Settings can still create one by hand — blocking sign-in on a failed
      // follow-up write would be a worse outcome than a missing default.
      if (householdError) captureException(new Error(householdError), { at: 'signup.createHousehold' });
    }

    setBusy(false);
    onDone();
  };

  const backToEmail = () => {
    setPhase('email');
    setError(null);
    setNotice(null);
    setCode('');
  };

  return {
    phase, email, code, name, busy, error, notice,
    setEmail, setCode, setName, requestCode, verify, submitName, backToEmail,
  };
}

export type SignInFlow = ReturnType<typeof useSignIn>;

export function SignInForm({
  flow,
  focus = false,
  centred = false,
}: {
  flow: SignInFlow;
  focus?: boolean;
  /** Under the basket, where everything else is in the middle. */
  centred?: boolean;
}) {
  const { colors } = useTheme();
  const t = useT();
  const { phase, busy, error } = flow;

  // The keyboard comes up when the caller says the page has arrived, not while
  // it is still on its way in.
  const email = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (focus && phase === 'email') email.current?.focus();
  }, [focus, phase]);

  return (
    <View style={styles.form}>
      <View style={styles.words}>
        <Text
          style={[type.h1, centred && styles.centred, { color: colors.ink }]}
          accessibilityRole="header"
        >
          {phase === 'email'
            ? t('auth.signInTitle')
            : phase === 'code'
              ? t('auth.codeTitle')
              : t('auth.nameTitle')}
        </Text>
        <Text style={[type.bodyRegular, centred && styles.centred, { color: colors.muted }]}>
          {phase === 'email'
            ? t('auth.emailSubtitle')
            : phase === 'code'
              ? flow.notice
              : t('auth.nameSubtitle')}
        </Text>
      </View>

      {phase === 'email' && (
        <FormField
          ref={email}
          label={t('auth.emailLabel')}
          value={flow.email}
          onChangeText={flow.setEmail}
          placeholder={t('auth.emailPlaceholder')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          onSubmitEditing={flow.requestCode}
          returnKeyType="send"
        />
      )}
      {phase === 'code' && (
        <FormField
          autoFocus
          label={t('auth.codeLabel')}
          value={flow.code}
          onChangeText={(v) => flow.setCode(v.replace(/\D/g, '').slice(0, 10))}
          placeholder={t('auth.codePlaceholder')}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={10}
          onSubmitEditing={flow.verify}
          returnKeyType="done"
        />
      )}
      {phase === 'name' && (
        <FormField
          autoFocus
          label={t('auth.yourName')}
          value={flow.name}
          onChangeText={flow.setName}
          placeholder={t('auth.yourNamePlaceholder')}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="givenName"
          maxLength={40}
          onSubmitEditing={flow.submitName}
          returnKeyType="done"
        />
      )}

      {error ? <Text style={[type.sub, { color: colors.crit }]}>{error}</Text> : null}

      {phase === 'email' && (
        <PrimaryButton label={t('auth.sendCode')} onPress={flow.requestCode} loading={busy} />
      )}
      {phase === 'code' && (
        <>
          <PrimaryButton label={t('auth.verify')} onPress={flow.verify} loading={busy} />
          <View style={styles.actions}>
            <Pressable onPress={flow.requestCode} disabled={busy} hitSlop={8}>
              <Text style={[type.body, { color: colors.accent }]}>{t('auth.resend')}</Text>
            </Pressable>
            <Pressable onPress={flow.backToEmail} hitSlop={8}>
              <Text style={[type.body, { color: colors.muted }]}>{t('auth.differentEmail')}</Text>
            </Pressable>
          </View>
        </>
      )}
      {phase === 'name' && (
        <PrimaryButton label={t('auth.nameContinue')} onPress={flow.submitName} loading={busy} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  words: { gap: spacing.xs },
  centred: { textAlign: 'center' },
  // Both links are translated and sit at body size, so together they overrun a
  // phone width in several languages ("Code erneut senden" + "Andere
  // E-Mail-Adresse verwenden"). Wrapping lets them stack instead of clipping.
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
