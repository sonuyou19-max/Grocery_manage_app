// The arithmetic behind the AI spend cap. Pure — no Deno, no network, no
// database — so check-ai-cost.mjs can exercise every branch of it, which
// matters more here than usual: this is the code that decides whether a bill
// can run away, and every one of its failure modes is silent.

/**
 * List prices, as micro-USD (millionths of a dollar) per token, input then
 * output. $1.00 per million input tokens is exactly 1 micro-USD per token,
 * which is why these numbers look suspiciously round. The ledger itself is in
 * integers: costMicros rounds every call UP, because floating-point money in a
 * spend cap is how a cap silently drifts.
 *
 * One entry per model this app calls. There used to be one price for all of
 * them, so the receipt re-read, on a model at twice the price, was booked at
 * half of what it cost. check-ai-cost fails when a function names a model that
 * is not here.
 *
 * VERIFY THESE against current pricing before trusting the ceiling.
 */
export const PRICES: Record<string, readonly [input: number, output: number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5],
  'claude-sonnet-5': [2, 10],
};

/** What nearly every call uses, and what a reservation assumes. */
export const DEFAULT_MODEL = 'claude-haiku-5-5';

/**
 * A model id carries its date ("claude-haiku-4-5-20251001"), so it is matched by
 * its beginning. One we do not know is charged as the dearest we do: guessing
 * high makes the cap bite early and somebody looks, guessing low hides a bill.
 */
export function priceOf(model: string): readonly [input: number, output: number] {
  const known = Object.keys(PRICES)
    .filter((m) => model === m || model.startsWith(`${m}-`))
    .sort((a, b) => b.length - a.length)[0];
  return known ? PRICES[known] : Object.values(PRICES).reduce((a, b) => (b[1] > a[1] ? b : a));
}

/**
 * Rough token count for a string.
 *
 * Three characters per token: the model in use counts about a third more tokens
 * for the same text than the four-character rule of thumb says. Wrong in both
 * directions, and worse for the non-Latin scripts this app ships in. It is
 * only ever used for the pre-flight RESERVATION, which is reconciled against
 * the real usage figures the moment the model replies, so an inaccurate guess
 * costs a few seconds of over-reservation and nothing else. It is deliberately
 * biased high (ceil, plus a fixed overhead for message framing) because
 * over-reserving is self-correcting and under-reserving is not.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3) + 8;
}

/** What a call actually cost, in micro-USD. Integer in, integer out. */
export function costMicros(
  inputTokens: number,
  outputTokens: number,
  model: string = DEFAULT_MODEL,
): number {
  const [input, output] = priceOf(model);
  const inTok = Number.isFinite(inputTokens) && inputTokens > 0 ? Math.round(inputTokens) : 0;
  const outTok = Number.isFinite(outputTokens) && outputTokens > 0 ? Math.round(outputTokens) : 0;
  // Up, and past the noise of multiplying by a tenth: 30 tokens are 3, not 4.
  return Math.max(0, Math.ceil(inTok * input + outTok * output - 1e-6));
}

/**
 * The most a call could possibly cost, charged before it is made.
 *
 * `maxTokens` is a hard ceiling the API enforces, so output cannot exceed it.
 * Input is estimated. Reserving the worst case and refunding the difference is
 * what makes the cap safe under concurrency: a thousand simultaneous requests
 * each reserve before any of them settles, so they cannot all slip through a
 * check that only looks at already-recorded spend.
 */
export function worstCaseMicros(promptText: string, maxTokens: number, model?: string): number {
  return costMicros(estimateTokens(promptText), maxTokens, model);
}

export interface Caps {
  /** Per-caller daily spend, across every function. */
  callerMicros: number;
  /** Everyone's daily spend, together. The actual protection against a bill. */
  globalMicros: number;
  /** Daily spend of everybody without an account, together. See capsFromEnv. */
  guestMicros: number;
  /** Per-caller daily call count for this one function. Secondary guard. */
  fnCalls: number;
}

export interface Totals {
  callerMicros: number;
  globalMicros: number;
  /** Left out for somebody signed in, whom that budget is not about. */
  guestMicros?: number;
  fnCalls: number;
}

export type DenyReason = 'caller_budget' | 'global_budget' | 'guest_budget' | 'caller_calls';

export interface Verdict {
  allowed: boolean;
  reason?: DenyReason;
}

/**
 * Is this call allowed, given the totals INCLUDING its own reservation?
 *
 * Checked global-first. When the whole platform is over budget, that is the
 * true reason the request is being refused, and reporting a per-caller limit to
 * someone who has barely used the app would send them chasing the wrong thing.
 *
 * Note `>` rather than `>=`: the totals already include this call's
 * reservation, so a caller who lands exactly on the cap has spent their
 * allowance and not exceeded it. Off-by-one here would refuse the last
 * legitimate call of every day.
 */
export function verdict(totals: Totals, caps: Caps): Verdict {
  if (totals.globalMicros > caps.globalMicros) return { allowed: false, reason: 'global_budget' };
  if ((totals.guestMicros ?? 0) > caps.guestMicros) return { allowed: false, reason: 'guest_budget' };
  if (totals.callerMicros > caps.callerMicros) return { allowed: false, reason: 'caller_budget' };
  if (totals.fnCalls > caps.fnCalls) return { allowed: false, reason: 'caller_calls' };
  return { allowed: true };
}

/**
 * Per-caller daily call ceilings, kept from the original limiter.
 *
 * These are no longer the primary control — spend is — but they still catch the
 * cheap-call flood that a spend cap would let through: a million categorize
 * calls that each cost a fraction of a cent add up to real infrastructure load
 * long before they add up to money.
 */
export const FN_CALL_CAPS: Record<string, number> = {
  categorize: 400,
  /*
   * The most expensive call in the app by a wide margin, and the only one that
   * sends images: four sections of a long receipt is roughly 6,400 input tokens
   * EACH before the prompt, against recipe-import's whole-page text.
   *
   * Twenty is a number a person can understand — "twenty receipts a day" — and
   * a household that shops daily uses one. It is deliberately below
   * recipe-import's forty despite both being bounded by the same spend cap,
   * because a refusal here should arrive as a count rather than as a budget
   * figure that moves with how many photographs somebody took.
   */
  'receipt-scan': 20,
  /*
   * Text only, and small — a few dozen short names against a shopping list, so
   * it costs a fraction of the scan that precedes it. Capped at twice that
   * scan's twenty rather than loosely, because it is also the endpoint a
   * re-match would call: editing the list and asking again is a reasonable
   * thing to do twice per receipt and not forty times.
   */
  'receipt-match': 40,
  'quick-add-parse': 120,
  'weekly-recap': 60,
  // The most expensive call in the app — up to 1400 output tokens against
  // categorize's 160 — so its count cap is the tightest.
  //
  // Where the spend cap alone would bite depends entirely on page size: a
  // maximum-length page reserves ~9,500 micros, so the $0.25 caller cap stops
  // it at ~26 a day, while a typical recipe page settles near 2,500 and would
  // run to ~100. Forty sits inside that band, which means a heavy but honest
  // day gets refused by a limit a person can understand ("forty recipes") in
  // most cases, rather than by a budget figure that moves with page length.
  // Without an entry here it fell through to the 100 default — the loosest end
  // of that range, for the most expensive call.
  'recipe-import': 40,
  // Once for every recipe that came from a link, right after it, so the same
  // forty. At its dearest it is one short read by each of the two models.
  'recipe-steps': 40,
  // Tapped, not rendered: this fires when a shopper opens ONE of their own
  // heavy items on the Climate Mix page, and every answer is cached in
  // item_swaps by (term, locale) for everyone after. So the honest ceiling is
  // curiosity, not basket size — a person who opened sixty different heavy
  // items in a day is not shopping. Well under categorize because the cache
  // absorbs the popular terms within days of launch and what is left is the
  // long tail, which by definition nobody asks about twice.
  'suggest-swaps': 60,
};

/**
 * Caps, with environment overrides.
 *
 * Overridable without a deploy because the right ceiling is a business
 * decision that changes with the user base, and finding out you set it too low
 * means the AI features are off for everyone until a deploy lands.
 *
 * The defaults. $1 a day for an account: a receipt scan really costs about four
 * cents, so this is what the twenty scans allowed above come to. It was $0.25
 * while re-reads were booked at a fraction of their price, and at the true price
 * that would stop somebody after five receipts. $25 a day for everybody together
 * is the circuit breaker; raise it deliberately as the user base grows, and
 * treat tripping it as an incident rather than a routine event.
 *
 * Without an account there is only an internet address to go by, and the caller
 * can put anything in the header it arrives in. So the $0.25 per address keeps
 * honest guests out of each other's way, and the $2 for all guests together is
 * the one that holds: a new made-up address for every request changes nothing
 * about it. When it trips, people with an account do not notice.
 */
export function capsFromEnv(
  fn: string,
  env: (key: string) => string | undefined,
  guest = false,
): Caps {
  const num = (key: string, fallback: number): number => {
    const raw = env(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    // A typo'd env var must not silently become a cap of NaN, which every
    // comparison would then wave through.
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  };
  return {
    callerMicros: guest
      ? num('AI_DAILY_CAP_MICROS_GUEST', 250_000)
      : num('AI_DAILY_CAP_MICROS_CALLER', 1_000_000),
    globalMicros: num('AI_DAILY_CAP_MICROS_GLOBAL', 25_000_000),
    guestMicros: num('AI_DAILY_CAP_MICROS_ALL_GUESTS', 2_000_000),
    fnCalls: num('AI_DAILY_CAP_CALLS_CALLER', FN_CALL_CAPS[fn] ?? 100),
  };
}
