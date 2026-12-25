import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { i18n } from '@/i18n';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from '@/i18n/languages';
import { decimalMarkFor, DEFAULT_REGION, formatMoney, regionByCode, REGIONS } from '@/i18n/regions';
import { guessPlace } from '@/lib/first-run';

/**
 * Region + UI language, chosen on first launch and changeable in Settings.
 * Persisted on-device. `t` and `money` read the active language per call, so
 * switching language re-renders every consumer via the context value.
 */
interface LocaleValue {
  region: string;
  language: string;
  /** Active currency code (ISO 4217), derived from the region. */
  currency: string;
  setLocale: (region: string, language: string) => void;
  /**
   * Try a country and language on without keeping them, or `null` to go back.
   *
   * For the country picker in the first run: every word and price on the stage
   * changes as you tap a flag, which is the confirmation that it worked, and
   * nothing is written until you carry on.
   */
  previewLocale: (choice: Choice | null) => void;
  /** The saved choice has been read. Until then the values here are a guess. */
  ready: boolean;
  /** Somebody has chosen. False on a fresh install, once `ready`. */
  chosen: boolean;
  t: (key: string, options?: Record<string, unknown>) => string;
  money: (minorUnits: number) => string;
  /** The same, for money that is not the reader's own: a receipt from abroad. */
  moneyIn: (minorUnits: number, currency: string) => string;
  /**
   * "0,75 kg", "2 Stk.", or a bare count. Null when nobody said how much.
   *
   * With more than one pack it says how many: "3 × 2 L", or "×3" when the pack
   * has no size. `quantity` is what is in ONE pack, so leaving the count out
   * sends somebody home with one carton instead of three.
   */
  amount: (
    quantity: number | null | undefined,
    unit: string | null | undefined,
    packs?: number | null,
  ) => string | null;
  /** The unit alone. Only pieces have a word; g and ml are the same everywhere. */
  unitName: (unit: string) => string;
}

interface Choice {
  region: string;
  language: string;
}

const STORE_KEY = 'korb.locale.v1';
const Ctx = createContext<LocaleValue | null>(null);

/** What the phone says about itself, for before anybody has been asked. */
function firstGuess(): Choice {
  let guess: ReturnType<typeof guessPlace> = { region: null, language: null };
  try {
    const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
    guess = guessPlace(locale, timeZone, REGIONS, LANGUAGE_CODES);
  } catch {
    // No Intl to ask. The defaults are a guess too.
  }
  return { region: guess.region ?? DEFAULT_REGION, language: guess.language ?? DEFAULT_LANGUAGE };
}

const unitIn = (unit: string, language: string): string =>
  unit === 'pcs' ? i18n.t('common.pcs', { locale: language }) : unit;

function amountIn(
  quantity: number | null | undefined,
  unit: string | null | undefined,
  packs: number | null | undefined,
  region: string,
  language: string,
): string | null {
  const count = packs != null && packs > 1 ? Math.round(packs) : 1;
  if (quantity == null) return count > 1 ? `×${count}` : null;
  const number = String(Math.round(quantity * 1000) / 1000).replace('.', decimalMarkFor(region));
  const size = unit ? `${number} ${unitIn(unit, language)}` : number;
  return count > 1 ? `${count} × ${size}` : size;
}

export function LocaleProvider({ children }: PropsWithChildren) {
  const [saved, setSaved] = useState<Choice | null>(null);
  const [draft, setDraft] = useState<Choice | null>(null);
  const [guess] = useState(firstGuess);
  const [ready, setReady] = useState(false);
  const { region, language } = draft ?? saved ?? guess;

  useEffect(() => {
    AsyncStorage.getItem(STORE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.language) {
            setSaved({ region: parsed.region ?? DEFAULT_REGION, language: parsed.language });
          }
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const setLocale = useCallback((nextRegion: string, nextLanguage: string) => {
    const next = { region: nextRegion, language: nextLanguage };
    setSaved(next);
    setDraft(null);
    AsyncStorage.setItem(STORE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  /**
   * Keep the engine's global locale in step with the active language, so code
   * that can't read this context — notably the error boundary, which sits above
   * the provider — still translates in the user's language via `i18n.t`.
   *
   * DURING RENDER, not in an effect, and that is the whole point.
   *
   * An effect runs after the tree has already rendered, so for one full pass
   * every child saw the new language while `i18n.locale` still held the old
   * one. That gap was not theoretical: i18n-js picks a pluralizer with
   * `registry[askedFor] || registry[i18n.locale]`, so the stale global decided
   * plural forms for a language that had not asked for it, and the screen
   * filled with `[missing "en.…many" translation]`. Worse, assigning to
   * `i18n.locale` re-renders nothing, so the wrong text stayed on screen until
   * something unrelated happened to re-render it.
   *
   * A complete pluralizer registry (i18n/plural-rules.ts) already stops that
   * particular symptom. This closes the same hole from the other side, for
   * every OTHER thing the global locale feeds — date and number formatting, and
   * any `i18n.t` call made without an explicit locale.
   *
   * Assigning to a module singleton mid-render is a side effect, which React
   * normally warns against. It is safe here precisely because it is idempotent
   * and derived: the same render always computes the same value, so a
   * discarded or replayed render leaves nothing behind to clean up.
   */
  i18n.locale = language;

  const value = useMemo<LocaleValue>(() => {
    const currency = regionByCode(region)?.currency ?? 'EUR';
    return {
      region,
      language,
      currency,
      setLocale,
      previewLocale: setDraft,
      ready,
      chosen: saved !== null,
      t: (key, options) => i18n.t(key, { locale: language, ...options }),
      // The REGION, not the language: a Belgian reading the app in English
      // still shops in a country that writes € 2,49. See Region.decimal.
      money: (minor) => formatMoney(minor, currency, region),
      moneyIn: (minor, other) => formatMoney(minor, other, region),
      amount: (quantity, unit, packs) => amountIn(quantity, unit, packs, region, language),
      unitName: (unit) => unitIn(unit, language),
    };
  }, [region, language, saved, ready, setLocale]);

  /*
   * The children are always here, chosen or not.
   *
   * This used to put something else in their place: a plain green view while the
   * choice was read, then a country page, then a greeting, and only then the
   * app. Three whole trees thrown away, and three cuts on screen, before anybody
   * had seen a list. Now the providers mount once, behind the launch cover in
   * components/boot-gate, and the first run is drawn over them.
   *
   * Nothing is shown in the wrong language meanwhile: the cover stays until
   * `ready`, and there are no words on it.
   */
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocale(): LocaleValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider');
  return ctx;
}

/** Shorthand for the translate function. */
export function useT(): LocaleValue['t'] {
  return useLocale().t;
}
