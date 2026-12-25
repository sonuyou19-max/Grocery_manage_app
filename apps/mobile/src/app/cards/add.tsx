import { Ionicons } from '@expo/vector-icons';
import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { Card } from '@/components/card';
import { CardsSignInGate } from '@/components/cards-sign-in-gate';
import { Door, DoorPair } from '@/components/door';
import { PrimaryButton } from '@/components/form';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { Screen } from '@/components/screen';
import { CardStock, MiniCard, TillCard } from '@/components/store-card';
import { useToast } from '@/components/toast';
import {
  diagnoseValue,
  normalizeCardValue,
  normalizeForSymbology,
  symbologyFromScanner,
  SYMBOLOGY_LABELS,
  type Symbology,
} from '@/lib/barcode';
import { haptics } from '@/lib/haptics';
import { useLoyaltyCards } from '@/lib/loyalty-cards';
import { orderedStoreOptions, recordStoreUse, useStorePrefs } from '@/lib/store-prefs';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { canonicalStore, findShops, getSupermarket, supermarketLabel } from '@/lib/supermarkets';
import { useAuth } from '@/store/auth';
import { useLocale, useT } from '@/store/locale';
import { DISPLAY_FONT, radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Add a loyalty card.
 *
 * The store comes first, before any camera or gallery access. That ordering is
 * deliberate: a card photographed with no idea which chain it belongs to is
 * unfilable, and asking afterwards means the user has already granted camera
 * permission for something we might then discard.
 *
 * Three capture routes, in descending reliability:
 *
 * 1. **Scan the card** — see "Two scanners" below.
 * 2. **Import a screenshot** — best-effort. `scanFromURLAsync` reads *only QR
 *    codes on iOS*, and on Android wants the barcode to fill most of the frame,
 *    so this fails often enough that it must fail *softly* — it drops into
 *    manual entry with an explanation rather than dead-ending.
 * 3. **Type the number** — always available, always works. Long loyalty numbers
 *    are printed on the card, and this is the only route that needs no
 *    permission at all.
 *
 * Whichever route is used, the last step shows the re-drawn code beside the
 * number so the user can check it against the physical card before saving.
 *
 * ---------------------------------------------------------------------------
 * Two scanners, and why the in-process one is the fallback
 * ---------------------------------------------------------------------------
 *
 * Preferred: `CameraView.launchScanner`, Google Play Services' own code scanner
 * (ML Kit). The camera is opened, driven and closed by Play Services in ITS
 * process, and every outcome — a code, a cancel, a device that cannot produce a
 * preview — comes back as a resolved or rejected promise.
 *
 * Fallback: mounting `<CameraView>` ourselves, which runs CameraX inside this
 * app.
 *
 * That ordering used to be the other way round, and it crashed. CameraX's
 * initialisation runs on its own background thread and retries for several
 * seconds before giving up with
 *
 *     CameraUnavailableException: Device reporting less cameras than
 *     anticipated. Available cameras: 0
 *
 * thrown from that thread. Nothing in JavaScript can catch it — not a try/catch
 * around the render, not an error boundary, not `onMountError`, which never
 * fires because the failure is not in the view. It reaches Android's default
 * uncaught-exception handler and takes the process down, typically well after
 * the user has moved on, so the crash does not even look like it came from the
 * scanner. Devices with no usable camera at all (emulators, some managed
 * handsets, a camera held by another app) are the ones that hit it — precisely
 * the devices where the answer should be "type the number instead".
 *
 * Handing the camera to Play Services removes our process from that failure
 * entirely, and costs nothing on devices where it works: same formats, same
 * result payload, better decoder, no camera permission prompt of our own. The
 * `<CameraView>` path survives only for the minority without Play Services —
 * where the risk is real but unavoidable, and where we have no alternative to
 * offer beyond manual entry, which is already one tap away.
 */

/** Everything the scanner can recognise that's plausible on a loyalty card. */
const SCAN_TYPES = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'code93',
  'codabar',
  'itf14',
  'qr',
  'pdf417',
  'aztec',
  'datamatrix',
] as const;

type Step = 'store' | 'method' | 'scan' | 'manual' | 'confirm';

/**
 * Did the Play Services scanner close because the user backed out of it?
 *
 * Backing out is not a failure and must leave the user exactly where they were,
 * with the method list still on screen; every other rejection means the scanner
 * could not do its job and we owe them the manual route with a reason.
 *
 * Matched on the coded error rather than the message, since the message is not
 * localised and not stable. Expo derives the code from the Kotlin exception
 * name, so `BarcodeScanningCancelledException` arrives as
 * `ERR_BARCODE_SCANNING_CANCELLED`; the substring test keeps working if that
 * derivation is ever adjusted. The message is checked too, purely as a second
 * chance — guessing "cancelled" wrong in the safe direction only costs a
 * needless trip to manual entry.
 */
function isScannerCancellation(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  const text = `${typeof code === 'string' ? code : ''} ${typeof message === 'string' ? message : ''}`;
  return /cancel/i.test(text);
}

export default function AddCardScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const t = useT();
  const { user, initializing } = useAuth();
  // undefined while auth resolves — addCard refuses until the scope is known,
  // so a card can't be filed under the device bucket by a launch-time race.
  const {
    addCard,
    loading: walletLoading,
    needsSignIn,
  } = useLoyaltyCards(initializing ? undefined : user?.id ?? null);
  const { showToast } = useToast();

  const [step, setStep] = useState<Step>('store');
  const [store, setStore] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [symbology, setSymbology] = useState<Symbology>('code128');
  // Explains why we've landed on manual entry, when we got there by failure
  // rather than by choice.
  const [manualReason, setManualReason] = useState<string | null>(null);
  /**
   * Did a scanner produce the current value, or did someone type it?
   *
   * Only a scanner sees a code's real payload. A typed number is the printed
   * one, which for a linear barcode is normally the same thing and for a QR
   * frequently is not — see LoyaltyCard.scanned. Tracked here so the confirm
   * step can say so before the card is saved rather than at the checkout.
   */
  const [scanned, setScanned] = useState(false);
  const [importing, setImporting] = useState(false);

  // Recomputed as the user types, so the warnings are live.
  const diagnosis = diagnoseValue(value);

  /**
   * What this chain's cards are known to use, when it disagrees with what we'd
   * draw. Advisory only — a hint confirmed in one country can be wrong in
   * another, so it never blocks saving.
   */
  const expected = store ? getSupermarket(store)?.cardFormat : undefined;
  const storeExpectation =
    expected && expected !== symbology && !diagnosis.options.includes(expected)
      ? t('cards.storeExpects', {
          store: supermarketLabel(store ?? '') ?? '',
          format: SYMBOLOGY_LABELS[expected],
        })
      : null;

  const chooseStore = (name: string) => {
    setStore(canonicalStore(name));
    setStep('method');
  };

  const onScanned = useCallback((scannedType: string, data: string) => {
    // The scanner's payload is the truth. Pick the symbology from what it
    // reported, then clean the value only in the way that symbology allows —
    // a QR code keeps every character, a printed number loses its spacing.
    const sym = symbologyFromScanner(scannedType, data);
    const clean = normalizeForSymbology(sym, data);
    if (!clean) return;
    setSymbology(sym);
    setValue(clean);
    setScanned(true);
    haptics.success();
    setStep('confirm');
  }, []);

  /**
   * Open a scanner — Play Services' where it exists, ours where it doesn't.
   *
   * The listener is attached BEFORE the launch and removed in `finally`,
   * because the native side emits `onModernBarcodeScanned` and only then
   * resolves the promise. Subscribing afterwards would miss the only event we
   * are here for, and leaving it attached would double-handle the next scan.
   *
   * `handled` guards the same result arriving twice — the scanner is meant to
   * fire once per launch, but `onScanned` advances a step, and a second call
   * would advance it again from a state that has already moved on.
   */
  const startScan = useCallback(async () => {
    if (!CameraView.isModernBarcodeScannerAvailable) {
      setStep('scan');
      return;
    }
    let handled = false;
    const subscription = CameraView.onModernBarcodeScanned(({ type, data }) => {
      if (handled) return;
      handled = true;
      onScanned(type, data);
    });
    try {
      await CameraView.launchScanner({ barcodeTypes: [...SCAN_TYPES] });
    } catch (error) {
      // No camera, no ML Kit module, Play Services mid-update: all the same
      // answer from here. Never fall back to mounting our own CameraView —
      // that is the code path this exists to avoid.
      if (!isScannerCancellation(error)) {
        setManualReason(t('cards.scannerUnavailable'));
        setStep('manual');
      }
    } finally {
      subscription.remove();
    }
  }, [onScanned, t]);

  /** Gallery import. Falls through to manual entry on any failure. */
  const importFromLibrary = async () => {
    setImporting(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setManualReason(t('cards.needPhotoAccess'));
        setStep('manual');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (picked.canceled || !picked.assets[0]) return;

      // Wrapped because a failed decode has been known to throw rather than
      // return empty in Android release builds (expo#35011) — a crash here
      // would lose the store the user already picked.
      let found: { type: string; data: string } | null = null;
      try {
        const results = await scanFromURLAsync(picked.assets[0].uri, [...SCAN_TYPES]);
        if (results.length > 0) found = results[0];
      } catch {
        found = null;
      }

      if (!found) {
        setManualReason(
          Platform.OS === 'ios' ? t('cards.importIosLimit') : t('cards.importFailed'),
        );
        setStep('manual');
        return;
      }
      onScanned(found.type, found.data);
    } finally {
      setImporting(false);
    }
  };

  const startManual = () => {
    setManualReason(null);
    setScanned(false);
    setStep('manual');
  };

  const confirmManual = () => {
    const clean = normalizeCardValue(value);
    if (!clean) return;
    // Take the diagnosis' pick, which agrees with guessSymbology but also
    // surfaces the options list the confirm step offers.
    setSymbology(diagnoseValue(clean).recommended);
    setScanned(false);
    setStep('confirm');
  };

  const save = () => {
    if (!store) return;
    const card = addCard({ store, value, symbology, scanned });
    if (!card) return;
    // Feed the store picker's recency ordering, same as item store choices do.
    recordStoreUse(store);
    haptics.success();
    showToast(t('cards.savedToast', { store: supermarketLabel(store) ?? store }));
    // back(), not replace('/cards'): the wallet is already the screen below
    // this one, so replacing would stack a second copy of it and make the next
    // back press look like it did nothing. The wallet re-renders with the new
    // card because both screens read the same store.
    goBack();
  };

  /* ------------------------------------------------------------- sign-in gate */

  // A card needs an owner, so there is nothing to do here without an account.
  // Checked before the camera step too: signing out mid-flow (or arriving by a
  // deep link) must not leave a form that silently refuses to save.
  if (needsSignIn) {
    return (
      <Screen title={t('cards.addTitle')} subtitle={t('cards.signInTitle')} onBack={goBack}>
        <CardsSignInGate />
      </Screen>
    );
  }

  /* -------------------------------------------------------------- scan step */

  // Full-bleed camera, outside the standard Screen shell.
  if (step === 'scan') {
    return <ScanStep onScanned={onScanned} onCancel={() => setStep('method')} onManual={startManual} />;
  }

  /* ------------------------------------------------------- everything else */

  const contentW = width - spacing.lg * 2;
  const storeName = store ? supermarketLabel(store) ?? store : null;

  return (
    <Screen
      title={t('cards.addTitle')}
      subtitle={storeName ?? t('cards.addSubtitle')}
      onBack={() => (step === 'store' ? goBack() : setStep(step === 'method' ? 'store' : 'method'))}
    >
      {step === 'store' && <StoreStep onPick={chooseStore} />}

      {step === 'method' && (
        <>
          <Door
            wide
            tint="fruit_veg"
            title={t('cards.scanCard')}
            hint={t('cards.scanCardHint')}
            art={<CardArt how="scan" store={store ?? ''} />}
            onPress={() => void startScan()}
          />
          <DoorPair>
            <Door
              tint="dairy_eggs"
              title={t('cards.importScreenshot')}
              hint={t('cards.importScreenshotHint')}
              art={<CardArt how="picture" store={store ?? ''} />}
              onPress={() => void importFromLibrary()}
              loading={importing}
            />
            <Door
              tint="bakery"
              title={t('cards.enterManually')}
              hint={t('cards.enterManuallyHint')}
              art={<CardArt how="type" store={store ?? ''} />}
              onPress={startManual}
            />
          </DoorPair>
        </>
      )}

      {step === 'manual' && (
        <>
          {manualReason && (
            <Card>
              <View style={styles.noticeRow}>
                <Ionicons name="information-circle-outline" size={20} color={colors.warn} />
                <Text style={[type.sub, { color: colors.ink, flex: 1 }]}>{manualReason}</Text>
              </View>
            </Card>
          )}
          <CardStock store={store ?? ''} size={190} style={styles.typed}>
            <View style={styles.plate}>
              <Text style={[type.label, { color: FAINT }]}>{t('cards.numberLabel')}</Text>
              <TextInput
                value={value}
                onChangeText={setValue}
                placeholder={t('cards.numberPlaceholder')}
                placeholderTextColor={FAINT}
                accessibilityLabel={t('cards.numberLabel')}
                autoFocus
                // Not "characters": Code 128 is case-sensitive, so force-upper
                // -casing a number that legitimately contains lowercase would
                // encode a different value than the card carries.
                autoCapitalize="none"
                autoCorrect={false}
                // Not numeric-only: some loyalty numbers carry letters, and the
                // encoder handles both.
                keyboardType="default"
                onSubmitEditing={confirmManual}
                returnKeyType="done"
                maxFontSizeMultiplier={1.2}
                style={styles.plateInput}
              />
            </View>
          </CardStock>
          <View style={styles.formatBlock}>
            <Text style={[type.sub, { color: colors.muted }]}>{t('cards.numberHint')}</Text>
            {/* Live diagnosis. The point is to catch, before saving, the two
                cases that otherwise only surface as a refused card at the till:
                a mistyped check digit, and a printed number longer than the
                barcode actually encodes. */}
            {diagnosis.warning && (
              <View style={styles.noticeRow}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.warn} />
                <Text style={[type.sub, { color: colors.ink, flex: 1 }]}>
                  {diagnosis.warning === 'nonStandardLength'
                    ? t('cards.warnNonStandard', { count: diagnosis.digits })
                    : t('cards.warnCheckDigit', {
                        format: SYMBOLOGY_LABELS[
                          diagnosis.warning === 'ean13CheckFailed'
                            ? 'ean13'
                            : diagnosis.warning === 'upcaCheckFailed'
                              ? 'upca'
                              : 'ean8'
                        ],
                      })}
                </Text>
              </View>
            )}
            {/* Chain-specific expectation, when we have one and it disagrees. */}
            {storeExpectation && (
              <View style={styles.noticeRow}>
                <Ionicons name="information-circle-outline" size={18} color={colors.accent} />
                <Text style={[type.sub, { color: colors.ink, flex: 1 }]}>{storeExpectation}</Text>
              </View>
            )}
          </View>
          <PrimaryButton
            label={t('common.continue')}
            onPress={confirmManual}
            disabled={!normalizeCardValue(value)}
          />
        </>
      )}

      {step === 'confirm' && (
        <>
          <View>
            <Text style={[type.h2, { color: colors.ink }]}>{t('cards.checkTitle')}</Text>
            <Text style={[type.sub, { color: colors.muted }]}>{t('cards.checkBody')}</Text>
          </View>
          {/* As it will be at the till, so what is compared is what is scanned. */}
          <TillCard store={store ?? ''} symbology={symbology} value={value} width={contentW} />
          <Card>
            {/* The exact symbology, not just barcode-vs-QR. A till expecting
                EAN-13 rejects the same digits drawn as Code 128, so when a value
                qualifies for a retail format the user has to be able to say so.
                Only formats this value can actually encode are offered. */}
            <View style={styles.formatBlock}>
              <Text style={[type.label, { color: colors.muted }]}>{t('cards.formatLabel')}</Text>
              <View style={styles.chips}>
                {diagnosis.options.map((option) => {
                  const active = option === symbology;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => setSymbology(option)}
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
                      <Text
                        style={[type.sub, { color: active ? colors.accent : colors.ink }]}
                        numberOfLines={1}
                      >
                        {SYMBOLOGY_LABELS[option]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {storeExpectation && (
                <Text style={[type.sub, { color: colors.muted }]}>{storeExpectation}</Text>
              )}
            </View>
            {/*
              A QR the user did not scan.

              This is the one combination the app cannot get right on its own,
              and it fails in the most convincing way possible. A linear barcode
              on a loyalty card normally encodes exactly the digits printed
              under it, so typing them reproduces the card. A QR is chosen
              precisely because it can hold more — an internal id, a URL — and
              the printed number is then just a label for humans. Drawn from
              that number the QR is well-formed, scans fine, and carries a
              payload the till has never seen.

              Nothing here can tell which kind a given retailer uses, so this
              says what it does know: where the value came from.
            */}
            {symbology === 'qr' && !scanned && (
              <View style={styles.noticeRow}>
                <Ionicons name="warning-outline" size={20} color={colors.warn} />
                <Text style={[type.sub, { color: colors.ink, flex: 1 }]}>
                  {t('cards.typedQrWarning')}
                </Text>
              </View>
            )}
          </Card>
          {/* Held until the wallet knows whose it is, so saving can't quietly
              no-op during the launch-time auth race. */}
          <PrimaryButton label={t('cards.saveCard')} onPress={save} loading={walletLoading} />
          <Pressable onPress={startManual} style={styles.backRow} hitSlop={8}>
            <Ionicons name="create-outline" size={18} color={colors.accent} />
            <Text style={[type.sub, { color: colors.accent }]}>{t('cards.editNumber')}</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

/* ---------------------------------------------------------------- store step */

/**
 * Which shop is this card for: a wall of cards, the shops you use first and then
 * the country's own. Typing looks through every shop Korb knows, wherever it is,
 * and whatever it does not know becomes a card with a colour of its own.
 */
function StoreStep({ onPick }: { onPick: (store: string) => void }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { t, region } = useLocale();
  const prefs = useStorePrefs();
  const [query, setQuery] = useState('');

  const clean = query.trim();
  const found = clean ? findShops(clean, prefs.custom) : orderedStoreOptions(prefs, region).map((o) => o.id);
  // Typed in full it is one of the cards already.
  const own = clean && !found.includes(canonicalStore(clean)) ? clean : null;
  const across = width >= 700 ? 4 : 2;
  const cardW = Math.floor((width - spacing.lg * 2 - spacing.md * (across - 1)) / across);
  const card = (id: string) => (
    <PressScale
      key={id}
      onPress={() => {
        haptics.tick();
        onPick(id);
      }}
      accessibilityRole="button"
      accessibilityLabel={supermarketLabel(id) ?? id}
    >
      <MiniCard store={id} width={cardW} />
    </PressScale>
  );

  return (
    <>
      <View style={[styles.find, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <Ionicons name="search" size={20} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('cards.findShop')}
          placeholderTextColor={colors.muted}
          accessibilityLabel={t('cards.findShop')}
          autoCorrect={false}
          returnKeyType="done"
          // Half a name is not a shop: with cards to choose from, Done only
          // puts the keyboard away.
          onSubmitEditing={() => own && found.length === 0 && onPick(own)}
          style={[styles.findInput, { color: colors.ink }]}
        />
      </View>
      <View style={styles.wall}>
        {found.map(card)}
        {own && card(own)}
      </View>
    </>
  );
}

/** The card in hand, the card in a picture, and its number: one for each way in. */
function CardArt({ how, store }: { how: 'scan' | 'picture' | 'type'; store: string }) {
  const { colors } = useTheme();
  if (how === 'scan') {
    return (
      <View style={styles.art}>
        <MiniCard store={store} width={88} blank />
        {(['tl', 'tr', 'bl', 'br'] as const).map((at) => (
          <View key={at} style={[styles.corner, styles[at], { borderColor: colors.ink }]} />
        ))}
      </View>
    );
  }
  if (how === 'picture') {
    return (
      <View style={[styles.phone, { borderColor: colors.ink, backgroundColor: colors.surface }]}>
        <MiniCard store={store} width={52} blank />
      </View>
    );
  }
  return (
    <View style={styles.keys}>
      {['1', '2', '3', '4', '5', '6'].map((n) => (
        <View key={n} style={[styles.key, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={[styles.keyText, { color: colors.ink }]} allowFontScaling={false}>
            {n}
          </Text>
        </View>
      ))}
    </View>
  );
}

/* ----------------------------------------------------------------- scan step */

function ScanStep({
  onScanned,
  onCancel,
  onManual,
}: {
  onScanned: (type: string, data: string) => void;
  onCancel: () => void;
  onManual: () => void;
}) {
  const t = useT();
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const [permission, requestPermission] = useCameraPermissions();
  // The camera fires repeatedly while a code is in frame; latch so we navigate
  // once instead of pushing the confirm step over and over.
  const [locked, setLocked] = useState(false);

  if (!permission) {
    return (
      <View style={[styles.camFallback, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <Safe style={[styles.camFallback, { backgroundColor: colors.bg }]}>
        <ScrollView {...scrollIndicator} contentContainerStyle={styles.permWrap}>
          <Ionicons name="camera-outline" size={44} color={colors.muted} />
          <Text style={[type.h2, { color: colors.ink, textAlign: 'center' }]}>
            {t('cards.cameraNeededTitle')}
          </Text>
          <Text style={[type.sub, { color: colors.muted, textAlign: 'center' }]}>
            {t('cards.cameraNeededBody')}
          </Text>
          {/* canAskAgain false means the OS won't show the prompt any more, so
              offering "Allow" again would do nothing — send them to typing. */}
          {permission.canAskAgain ? (
            <PrimaryButton label={t('cards.allowCamera')} onPress={() => void requestPermission()} />
          ) : (
            <PrimaryButton label={t('cards.enterManually')} onPress={onManual} />
          )}
          <Pressable onPress={onCancel} style={styles.backRow} hitSlop={8}>
            <Text style={[type.sub, { color: colors.muted }]}>{t('common.cancel')}</Text>
          </Pressable>
        </ScrollView>
      </Safe>
    );
  }

  return (
    <View style={styles.camRoot}>
      <CameraView
        style={StyleSheet.absoluteFill}
        barcodeScannerSettings={{ barcodeTypes: [...SCAN_TYPES] }}
        onBarcodeScanned={({ type, data }) => {
          if (locked) return;
          setLocked(true);
          onScanned(type, data);
        }}
      />
      <Safe style={styles.camOverlay}>
        <Text style={styles.camHint}>{t('cards.scanHint')}</Text>
        {/* A window to aim through — scanning isn't restricted to it, but it
            tells the user how close to hold the card. */}
        <View style={styles.reticle} />
        <View style={styles.camActions}>
          <Pressable onPress={onManual} style={styles.camButton} hitSlop={8}>
            <Text style={styles.camButtonText}>{t('cards.enterManually')}</Text>
          </Pressable>
          <Pressable onPress={onCancel} style={styles.camButton} hitSlop={8}>
            <Text style={styles.camButtonText}>{t('common.cancel')}</Text>
          </Pressable>
        </View>
      </Safe>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    // Translations run long (Dutch/German especially), so a chip may need to
    // wrap to its own row rather than overflow.
    maxWidth: '100%',
  },
  find: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 50,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
  },
  findInput: { flex: 1, minWidth: 0, height: 48, fontSize: 16 },
  wall: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  typed: { borderRadius: radii.lg, padding: spacing.lg, paddingTop: spacing.xxl },
  plate: { backgroundColor: PAPER, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  plateInput: { color: PRINT, fontFamily: DISPLAY_FONT, fontSize: 24, letterSpacing: 1.5, height: 48, padding: 0 },
  art: { width: 112, height: 84, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 18, height: 18 },
  tl: { left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 8 },
  tr: { right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 8 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 8 },
  br: { right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 8 },
  phone: { width: 66, height: 84, borderWidth: 3, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  keys: { width: 96, height: 84, flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignContent: 'center', justifyContent: 'center' },
  key: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontFamily: DISPLAY_FONT, fontSize: 17, lineHeight: 21 },
  noticeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
  },
  formatBlock: { gap: spacing.sm, paddingTop: spacing.sm },

  camRoot: { flex: 1, backgroundColor: '#000000' },
  camFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  permWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  camOverlay: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.xl,
  },
  camHint: {
    ...type.body,
    color: '#FFFFFF',
    textAlign: 'center',
    // Legible over whatever the camera happens to be pointing at.
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowRadius: 6,
  },
  reticle: {
    width: '86%',
    aspectRatio: 1.6,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.9)',
    borderRadius: radii.md,
  },
  camActions: { flexDirection: 'row', gap: spacing.md },
  camButton: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  camButtonText: { ...type.body, color: '#FFFFFF' },
});
