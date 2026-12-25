/**
 * Navigating out of a <Modal> has to wait for the Modal.
 *
 * On Android a react-native <Modal> is its own native window. Push a route while
 * one is up and the navigation lands underneath it — the user gets a blank
 * screen with no way back. It is not a rare edge: it has shipped FOUR times, in
 * four unrelated features, written weeks apart — and the fourth is the reason
 * this file no longer trusts InteractionManager as a fix.
 *
 *   recipe.tsx confirmed an import and navigated in the same commit that
 *   unmounted the review sheet. First occurrence.
 *
 *   create-sheet.tsx called onClose() and pushed on the next line. Correct for
 *   as long as closing was synchronous, and a crash the moment the sheet grew a
 *   160ms exit animation. Nobody touched the navigation; it broke anyway.
 *
 *   pantry.tsx opened the paywall from inside the staple sheet without closing
 *   it. The unlocked branch DID close first, with a comment explaining why —
 *   which is the clearest evidence available that knowing about the hazard is
 *   not sufficient to avoid it.
 *
 *   recipe.tsx again. The FIX for the first occurrence used
 *   `InteractionManager.runAfterInteractions` to wait out the review sheet's
 *   dismissal, and it shipped, and it did not work: RN's built-in <Modal>
 *   animation is native-driven and registers no interaction handle, so the
 *   callback could fire on the very next frame — before the native window
 *   had gone anywhere. The bug report was identical to the first: a blank
 *   cover, gone the instant you tap Back because the screen underneath was
 *   correct the whole time. The real fix moved the animation itself into JS
 *   (RecipeReviewSheet now drives its own fade with reanimated, exactly like
 *   create-sheet.tsx) so `useDeferUntilClosed` has something true to wait on.
 *
 * So the ordering gets a guard instead of a convention. lib/modal-nav.ts holds
 * the one implementation; this asserts the files that need it still use it —
 * and, after the fourth occurrence, that nothing has quietly gone back to
 * InteractionManager or a bare timer to get there.
 *
 * An allowlist rather than a pattern match, for the same reason check-plus-gate
 * uses one: the failure to catch is a call site QUIETLY LOSING the deferral
 * during an unrelated refactor, and anything inferred from the file's own
 * contents stops looking at exactly that moment. A new modal that navigates
 * belongs on this list — add it when you write it.
 *
 * Run with `pnpm --filter mobile check:modal-nav`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');

/** The one place the deferral is implemented. */
const OWNER = 'lib/modal-nav.ts';

/** The shared dialog that applies the deferral for everything inside it. */
const SHEET = 'components/sheet.tsx';

let failures = 0;
const fail = (title, lines) => {
  failures += 1;
  console.log(`FAIL ${title}`);
  for (const line of lines) console.log(`  ${line}`);
};

/** Every .ts/.tsx under src, as paths relative to it. */
const walk = (dir, base = dir) => {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, base));
    else if (/\.tsx?$/.test(name)) out.push(relative(base, full).split('\\').join('/'));
  }
  return out;
};

const read = (rel) => {
  try {
    return readFileSync(join(SRC, rel), 'utf8');
  } catch {
    return null;
  }
};

/**
 * Source with comments removed.
 *
 * Needed because the first version of this file failed on modal-nav.ts's own
 * documentation, which names `setTimeout(nav, 300)` as the wrong approach. A
 * check that reads prose as code is the same defect in reverse as a check a
 * comment can satisfy — and this repo has now produced one of each.
 */
const code = (text) =>
  text == null ? null : text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/* ------------------------------------------- 1. the helper still exists */

const owner = read(OWNER);
if (!owner || !/export function useDeferUntilClosed/.test(owner)) {
  fail('lib/modal-nav.ts must export useDeferUntilClosed', [
    'Every site below depends on it. If it moved, move this check with it.',
  ]);
} else {
  console.log('ok   useDeferUntilClosed is where the call sites expect it');
}

/*
 * The helper must key on a caller-supplied flag, not on a timer. A setTimeout
 * would pass every other assertion here while re-encoding the exact guess —
 * "a dismissal takes about this long" — that broke create-sheet.tsx when its
 * animation duration changed.
 */
if (owner && /setTimeout/.test(code(owner))) {
  fail('the deferral must not be time-based', [
    'lib/modal-nav.ts contains setTimeout. Waiting a fixed number of milliseconds',
    'guesses at the dismissal duration; the whole point is to observe it instead.',
  ]);
} else if (owner) {
  console.log('ok   the deferral observes the close rather than timing it');
}

/* --------------------------- 2. every navigating modal defers, found not listed */

/*
 * This used to be a hand-maintained list of files known to navigate from inside
 * a Modal. It passed for months while components/household-switcher.tsx did
 * exactly the forbidden thing — `setOpen(false)` then `router.push(...)` on the
 * next line — because nobody had added it. A list of known offenders cannot
 * catch the one you did not know about, which is the only kind that ships.
 *
 * So the files are found instead of named. A file owning a raw <Modal> AND
 * navigating out of it must defer; going through <Sheet> satisfies that by
 * construction, since the only way out of a Sheet is dismiss(action).
 */
const NAVIGATES = /\brouter\.(push|replace|back|navigate)\s*\(|\brequirePlus\s*\(/;

/**
 * The JSX inside each <Modal>…</Modal>, so navigation ELSEWHERE in the file
 * does not read as navigation from inside the dialog.
 *
 * The first version compared at file level and flagged settings.tsx, which
 * presents the locale chooser in a full-screen Modal and separately pushes
 * routes from the settings list below it. A guard that cries wolf on correct
 * code gets switched off, so it has to be able to tell where the call is.
 *
 * KNOWN LIMIT: this sees navigation written in the Modal's own JSX, not
 * navigation inside a child component the Modal renders. All four historical
 * bugs were the former — an onPress written inline — so it catches the shape
 * that has actually shipped. The latter is covered from the other direction:
 * a child of a <Sheet> can only leave via dismiss(), which always waits.
 */
const modalRegions = (text) => {
  const out = [];
  let i = 0;
  for (;;) {
    const start = text.indexOf('<Modal', i);
    if (start === -1) break;
    const end = text.indexOf('</Modal>', start);
    out.push(text.slice(start, end === -1 ? text.length : end));
    i = end === -1 ? text.length : end + 8;
  }
  return out;
};

const offenders = [];
for (const rel of walk(SRC)) {
  if (rel === OWNER || rel === SHEET) continue;
  const text = code(read(rel));
  if (!text) continue;
  // Raw <Modal> only: a <Sheet> already carries the deferral.
  if (/useDeferUntilClosed|useSheetDismiss/.test(text)) continue;
  if (modalRegions(text).some((region) => NAVIGATES.test(region))) offenders.push(rel);
}

if (offenders.length) {
  fail('a modal navigates without waiting for its own window to close', [
    ...offenders.map((rel) => `  ${rel}`),
    'On Android a <Modal> is its own native window, so a route pushed while it',
    'is up lands UNDERNEATH it and the user gets a blank screen. Either render',
    `the dialog with <Sheet> (${SHEET}) and leave via dismiss(action), or call`,
    'useDeferUntilClosed keyed on the Modal\'s real visibility.',
  ]);
} else {
  console.log('ok   no modal navigates before its window is gone');
}

/* ------------------------- 2b. a transparent modal drives its own animation */

/*
 * RN's `animationType` cross-fades or slides the whole native window, which
 * cannot be coordinated with anything drawn inside it and looks nothing like
 * the rest of the app. Every dialog now scales out of the screen edge via
 * <Sheet>, so a transparent Modal must sit at "none".
 *
 * Full-screen (non-transparent) modals are exempt: settings presents the locale
 * chooser as a screen, where a native slide is exactly right.
 */
const stock = [];
for (const rel of walk(SRC)) {
  if (rel === SHEET) continue;
  const text = code(read(rel));
  if (!text) continue;
  for (const m of text.matchAll(/<Modal\b([^>]*)>/g)) {
    const props = m[1];
    if (!/\btransparent\b/.test(props)) continue;
    if (!/animationType=["']none["']/.test(props)) stock.push(rel);
  }
}

if (stock.length) {
  fail('a transparent modal uses React Native\'s own animation', [
    ...[...new Set(stock)].map((rel) => `  ${rel}`),
    'animationType fades or slides the native window, which cannot be timed',
    'against anything drawn inside it. Use <Sheet>, or set animationType="none"',
    'and drive the motion with Reanimated as item-sheet and quick-add-sheet do.',
  ]);
} else {
  console.log('ok   every transparent modal drives its own animation');
}

/* ------------------- 3. nobody trusts InteractionManager for this again */

/*
 * The exact mechanism that looked like a fix for occurrence #1 and was not:
 * it waits for JS "interactions" (gestures, explicit handles), and a native
 * Modal's own animation registers none. Its presence ANYWHERE in the modal
 * story is a sign someone is reaching for the thing that already failed here
 * once, so this fails loud rather than trusting a call site to remember why.
 */
const suspects = [...walk(SRC).filter((rel) => /<Modal\b/.test(read(rel) ?? '')), 'app/recipe.tsx'];
const reachedForIt = suspects.filter((rel) => {
  const text = read(rel);
  return text && /InteractionManager/.test(code(text));
});
if (reachedForIt.length) {
  fail('InteractionManager does not wait for a native Modal to close', [
    ...reachedForIt.map((rel) => `${rel} references InteractionManager.`),
    'It registers no handle for a native Modal animation and can fire before',
    'the window is actually gone — that shipped once already. Use',
    'useDeferUntilClosed, keyed on a boolean YOU flip once your own JS-driven',
    'exit animation has finished (see recipe-review-sheet.tsx).',
  ]);
} else {
  console.log('ok   nothing reaches for InteractionManager to wait out a Modal');
}

/*
 * recipe.tsx must not navigate straight out of its own onConfirm. The confirm
 * handler's job is to write the data and remember WHERE to go; only the
 * review sheet's `onDismissed` callback may actually call router.* — pinned
 * by name since "somewhere in this file, eventually" is exactly the gap the
 * first three occurrences of this bug all lived in.
 */
const recipe = read('app/recipe.tsx');
if (!recipe || !/onDismissed=\{onReviewDismissed\}/.test(recipe)) {
  fail('recipe.tsx must navigate from RecipeReviewSheet\'s onDismissed, not onConfirm', [
    'Look for `onDismissed={onReviewDismissed}` on the <RecipeReviewSheet /> element.',
    'Confirming a write and leaving the screen are two different moments; conflating',
    'them is the original blank-screen bug, however it is currently spelled.',
  ]);
} else {
  console.log('ok   recipe.tsx navigates from onDismissed, not from confirm');
}

/*
 * And the sheet has to actually offer that callback and fire it — a
 * `RecipeReviewSheet` that stopped calling `onDismissed` would make the check
 * above pass on dead code.
 */
const reviewSheet = read('components/recipe-review-sheet.tsx');
// Matches `onDismissed?.()` and the ref-cached `onDismissedRef.current?.()` —
// the ref exists to dodge a stale-closure problem, not to change what fires.
if (!reviewSheet || !/onDismissed(Ref\.current)?\?\.\(\)/.test(code(reviewSheet))) {
  fail('recipe-review-sheet.tsx must call onDismissed() once it has actually closed', [
    'Without this, recipe.tsx has nothing to hang the navigation on and either',
    'navigates too early (the original bug) or never navigates at all.',
  ]);
} else {
  console.log('ok   recipe-review-sheet.tsx reports its own close');
}

/* ================== a sheet can always shrink to fit the screen ============ */

/*
 * The card's wrapper carries three constraints — alignSelf, maxHeight and
 * flexShrink — and they are the only reason a tall sheet caps and scrolls
 * instead of running off the bottom of the screen.
 *
 * They are unusually easy to delete, because the comment right above them warns
 * the next reader NOT to put layout in that view. That warning is about things
 * which ENLARGE it (padding, margin, a minimum size) and would cover the strip
 * a tap outside the card has to land on; these three can only make it smaller.
 * Nothing in the code says which is which, so this does.
 *
 * The symptom if they go is not a crash. It is the purchase history opening
 * with its last row sliced in half by the screen edge, which reads as a
 * rendering glitch rather than a missing style.
 *
 * The wrapper used to be a Pressable — it was what stopped a tap on the card
 * from closing the sheet — and is a `box-none` View now, because an ancestor
 * Pressable takes the responder on touch down and no sheet in the app could be
 * scrolled on iOS. See check-sheet-scroll.mjs; matched by its style rather than
 * its tag so that the two files are not each other's tripwire.
 */
const sheetSrc = readFileSync(join(SRC, 'components', 'sheet.tsx'), 'utf8');
const sheetCode = sheetSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const wrapperStyled = /style=\{styles\.(cardWrap\w*)\}/.exec(sheetCode);
if (!wrapperStyled) {
  fail("the sheet's card wrapper has no style", [
    'Without one it is a flex item at flexShrink: 0 with an indefinite height,',
    'so a card taller than the screen cannot shrink and a percentage maxHeight',
    'inside it resolves against nothing. Tall sheets then overflow the screen',
    'instead of scrolling. See components/sheet.tsx.',
  ]);
} else {
  const name = wrapperStyled[1];
  const decl = new RegExp(`${name}:\\s*\\{([^}]*)\\}`).exec(sheetCode);
  const body = decl?.[1] ?? '';
  const missing = [];
  if (!/maxHeight:\s*["']100%["']/.test(body)) missing.push('maxHeight: "100%"');
  if (!/flexShrink:\s*1/.test(body)) missing.push('flexShrink: 1');
  if (missing.length) {
    fail(`the sheet's card wrapper lost ${missing.join(' and ')}`, [
      'Both are load-bearing. maxHeight gives percentages inside the card a',
      'definite bound; flexShrink lets that bound actually squeeze it. Removing',
      'either makes a long sheet run off the bottom of the screen rather than',
      'scroll — silently, and only for users with enough data to notice.',
    ]);
  } else {
    console.log('ok   the sheet card can shrink and is bounded by the screen');
  }
}

/*
 * A sheet whose body is a scrolling list has to be able to shrink too, or the
 * bound above stops at the card and the list inside keeps its full content
 * height. Checked on the ledger specifically because it is the one with an
 * unbounded number of rows.
 */
const ledger = readFileSync(join(SRC, 'components', 'purchase-ledger.tsx'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');
if (!/sheet:\s*\{[^}]*flexShrink:\s*1/.test(ledger)) {
  fail('the purchase ledger card can no longer shrink', [
    'Its maxHeight caps the card, but without flexShrink the cap is ignored',
    'when the rows exceed it and the list overflows the sheet.',
  ]);
} else if (/showsVerticalScrollIndicator=\{false\}/.test(ledger)) {
  fail('the purchase ledger hides its scroll indicator', [
    'It is the only thing on screen telling the user the history continues',
    'below the fold. Hiding it is what made a clipped list look like a bug.',
  ]);
} else {
  console.log('ok   the ledger shrinks and shows that it scrolls');
}

/*
 * The ledger used to cap itself with `maxHeight: '80%'` on the outer card,
 * relying on that percentage resolving through Sheet's Pressable / Animated.View
 * / Pressable chain to eventually squeeze the ScrollView several levels down.
 * That resolution needs something in the chain to be forced to a concrete size
 * before Yoga can answer "80% of what", and a long history supplies that
 * (content alone exceeds the cap) while one or two rows do not — which is
 * exactly why "many purchases scrolls correctly, one or two cuts off the row"
 * was the reported symptom rather than a uniform failure.
 *
 * The fix is a measured NUMBER (useWindowDimensions × 0.8, minus the header's
 * real height from onLayout) applied directly to the card and the ScrollView,
 * matching the pattern every other capped sheet in this app already uses —
 * see staples-sheet's `maxHeight: 380` and recipe-review-sheet's `maxHeight:
 * 320`. Both checks below fail if the file drifts back toward the percentage
 * version, in either half: the computation itself, or its use in the JSX.
 */
if (/maxHeight:\s*["']\d+%["']/.test(ledger)) {
  fail('the purchase ledger has a percentage maxHeight again', [
    'That is the exact shape of the regression: it resolves through several',
    "content-sized ancestors and is unreliable for short lists. Use a number",
    'computed from useWindowDimensions instead — see cardCap / scrollCap.',
  ]);
} else if (!/=\s*useWindowDimensions\(\)/.test(ledger)) {
  // The identifier alone is not enough — it still matches the import line
  // after the CALL is deleted, which is exactly the shape a "clean up an
  // unused-looking hook" edit takes. Require the call, not just the name.
  fail('the purchase ledger no longer measures the window', [
    'cardCap and scrollCap both derive from useWindowDimensions. Without it',
    'there is no numeric replacement for the percentage this component used',
    'to rely on, and nothing bounds the card at all.',
  ]);
} else if (!/maxHeight:\s*cardCap/.test(ledger) || !/maxHeight:\s*scrollCap/.test(ledger)) {
  fail('the computed caps are no longer wired to the card and the scroll area', [
    'cardCap must reach the GlassView and scrollCap must reach the ScrollView.',
    'A cap that is computed but not applied is silent — nothing fails, the',
    'sheet just goes back to being unbounded.',
  ]);
} else {
  console.log('ok   the ledger caps itself with a measured number, not a percentage');
}

/* ---------------- a list's ceiling is the room, not a constant ------------ */

/*
 * The overflow sheet had the card capped from the window and the LIST capped at
 * a flat 380dp, inherited from the `staples-sheet` it replaced. 380 is the
 * lower of the two on every phone made since, so the card's cap never once
 * decided anything: the sheet came out at roughly 512dp on an 874dp screen,
 * with a third of the screen empty above it and the rest of the list past the
 * fold. "I can't scroll up this list, it feels stuck" — a sheet that is plainly
 * not full, over a list that plainly is.
 *
 * A constant is exactly the wrong shape for this number. It cannot know the
 * screen, and it cannot know the chrome it has to sit under either: the title
 * wraps at large font scales and in longer languages, and the card's floor
 * moves with the gesture bar. So the assertion is not "there is a cap" — the
 * broken version had one — but that the cap is DERIVED: the window, less what
 * onLayout measured.
 *
 * Kept separate from the ledger's block above because the two files fail
 * differently. The ledger's regression is a percentage that will not resolve;
 * this one's is a number that resolves perfectly and is simply not the room
 * available.
 */
const overflow = code(read('components/overflow-sheet.tsx') ?? '');

/*
 * Literal caps, anywhere in the file. Written as an enumeration of what the
 * file may say rather than a ban on "380", because the bug is a hard-coded
 * ceiling and 320 or 420 would be the same bug — this repo has already shipped
 * a guard that blacklisted one spelling and passed against the next.
 */
const literalCaps = [...overflow.matchAll(/maxHeight:\s*([^,\n}]+)/g)].map((m) =>
  m[1].trim(),
);

if (!overflow) {
  fail('components/overflow-sheet.tsx is missing', [
    'It owns the "see all" sheet for four Insights cards.',
  ]);
} else if (literalCaps.some((v) => /^["']?\d/.test(v))) {
  fail('the overflow sheet caps its list with a constant again', [
    `  maxHeight: ${literalCaps.filter((v) => /^["']?\d/.test(v)).join(', ')}`,
    '',
    'A number written here cannot be the room the sheet has — it is smaller',
    'than the card cap on every modern phone, so it, and not the cap, decides',
    'how much list you get. That is the 380 that made the staples sheet stop',
    'at eleven rows with a third of the screen unused above it.',
  ]);
} else if (!/=\s*useWindowDimensions\(\)/.test(overflow)) {
  fail('the overflow sheet no longer measures the window', [
    'cardCap derives from it, and scrollCap from cardCap. Without the call',
    'there is nothing for either ceiling to be a fraction OF.',
  ]);
} else if (!/cardCap\s*-\s*chrome/.test(overflow)) {
  fail('the list ceiling no longer subtracts the chrome around it', [
    'scrollCap is the room LEFT for rows: the card cap, less the handle, the',
    'title, the Done row, the padding and the gesture bar. Capping the list at',
    'the card cap instead overflows the card by the height of all of that, and',
    'the GlassView clips it — silently, and from the bottom, which takes the',
    'Done button with it.',
  ]);
} else if ((overflow.match(/onLayout=/g) ?? []).length < 2) {
  fail('the overflow sheet no longer measures its chrome', [
    'Both blocks — the handle-and-title above the list and the Done row below',
    'it — are measured, because a title wraps at large font scales and in',
    'longer languages. A constant subtracted for them is wrong on exactly the',
    'devices where the room is tightest.',
  ]);
} else if (!/maxHeight:\s*cardCap/.test(overflow) || !/maxHeight:\s*scrollCap/.test(overflow)) {
  fail('the computed caps are no longer wired to the card and the list', [
    'cardCap must reach the GlassView and scrollCap must reach the ScrollView.',
    'A cap that is computed but not applied is silent.',
  ]);
} else if (!/scroll:\s*\{[^}]*flexGrow:\s*0/.test(overflow)) {
  fail('the overflow sheet list can grow past its own rows', [
    'scrollCap is a CEILING, never a floor. With flexGrow the ScrollView takes',
    'the whole cap whatever it holds, and a three-row list becomes a',
    'full-height sheet with three rows stranded at the top of it.',
  ]);
} else if (!/scroll:\s*\{[^}]*flexShrink:\s*1/.test(overflow)) {
  fail('the overflow sheet list can no longer shrink', [
    'Without it the ceiling is ignored when the rows exceed it and the list',
    'overflows the card, which clips — the same failure the cap exists for.',
  ]);
} else {
  console.log('ok   the overflow sheet gives its list the room the screen has');
}

/* ------------- the deferral must key on the WINDOW, not on the prop ------- */

/*
 * `useDeferUntilClosed(open)` runs its action one frame after `open` goes
 * false. That is only correct when `open` is the Modal's real visibility.
 *
 * With the shared <Sheet>, it is not. The Modal is driven by `mounted`, which
 * outlives `visible` by a whole exit animation so the fold-away has something
 * to play on. Key the deferral on `visible` and the action fires ~200ms early,
 * while the window is still up.
 *
 * On Android that was survivable — two Modals are two windows and the second
 * lands on top. On iOS it is not: UIKit refuses to present a view controller
 * while one is already presenting, so the second sheet never appears AND the
 * screen underneath is left with a transparent Modal over it eating every
 * touch. The Pantry's purchase ledger did exactly this: "it doesn't open
 * anything and the tab gets stuck".
 *
 * range-picker.tsx had already hit this and written the fix down. pantry.tsx
 * still had the old shape, and nothing here noticed — so the rule is now the
 * assertion rather than the anecdote: only a file that OWNS a Modal may use the
 * primitive, and it must pass its own `mounted`. Everything else goes through
 * `useSheetDismiss()`, which cannot express the wrong timing at all.
 */
const DEFER_OWNERS = ['components/sheet.tsx', 'components/recipe-review-sheet.tsx'];

const deferrers = walk(SRC).filter((rel) => {
  if (rel === OWNER) return false;
  return /useDeferUntilClosed\s*\(/.test(code(read(rel) ?? ''));
});

const strangers = deferrers.filter((rel) => !DEFER_OWNERS.includes(rel));
if (strangers.length) {
  fail(`${strangers.length} file(s) defer on their own instead of the Sheet's dismiss`, [
    ...strangers.map((f) => `  ${f}`),
    '',
    'Only a file that owns a <Modal> may use useDeferUntilClosed, because only',
    'it can see `mounted`. Everyone else must call useSheetDismiss() and pass',
    'the follow-up to dismiss(action) — the Sheet then runs it once its window',
    'is really gone.',
  ]);
} else {
  console.log(`ok   only the ${DEFER_OWNERS.length} Modal owners defer for themselves`);
}

const mistimed = DEFER_OWNERS.filter((rel) => {
  const text = code(read(rel) ?? '');
  return !/useDeferUntilClosed\(mounted\)/.test(text);
});
if (mistimed.length) {
  fail(`${mistimed.length} Modal owner(s) no longer key the deferral on \`mounted\``, [
    ...mistimed.map((f) => `  ${f}`),
    '',
    '`visible` goes false a whole exit animation before the window is gone.',
    'Deferring on it fires the follow-up into a Modal that is still up, which',
    'on iOS means the next sheet never opens and the screen behind it locks.',
  ]);
} else {
  console.log('ok   ...and both key it on the Modal, not on the prop that drives it');
}

/* ------------------------- every sheet brings its own surface ------------- */

/*
 * <Sheet> supplies the scrim, the motion, and a wrapper that can shrink. It
 * deliberately supplies NO fill: a bottom sheet and a little centred menu want
 * different surfaces, so the card is the caller's.
 *
 * Which means a caller that forgets one gets a sheet with no background at all.
 * The receipt review's item picker did exactly that and rendered fully
 * transparent — the list of prices underneath showed straight through the
 * options, and the two sets of rows interleaved into something unreadable.
 *
 * A surface is a GlassView, a Frosted, or a plain View carrying a
 * backgroundColor; text-prompt-modal and weekly-list-sheet use the last of
 * those and are perfectly correct. The rule is that there IS one.
 */
const sheetUsers = walk(SRC).filter((rel) => {
  // The file that DEFINES Sheet is never a caller of it. It is excluded by
  // name rather than by pattern because it does contain the text `<Sheet>` —
  // inside the error string useSheetDismiss throws. Comments are stripped
  // above; string literals are not, and a rule that reads prose out of one is
  // the same mistake this session has now made three times.
  if (rel === SHEET) return false;
  return /<Sheet[\s>]/.test(code(read(rel) ?? ''));
});

/*
 * Inside each <Sheet> region, not anywhere in the file.
 *
 * The first version asked whether the FILE mentioned a surface, which review.tsx
 * does several times for things that are not the picker — so it passed against
 * the transparent sheet it was written to catch. Sheets do not nest, so the
 * region is everything between the opening tag and its </Sheet>.
 */
const sheetRegions = (text) => {
  const out = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf('<Sheet', at);
    if (open < 0) break;
    const close = text.indexOf('</Sheet>', open);
    if (close < 0) break;
    out.push(text.slice(open, close));
    at = close + 1;
  }
  return out;
};

const HAS_SURFACE = /<GlassView\b|<Frosted\b|backgroundColor:\s*colors\.(surface|bg)/;
/*
 * Only a sheet that lays out its OWN content needs its own surface. Several
 * hand the whole card to a child component — range-picker's RangeMenu exists
 * precisely so it can sit inside the Sheet and call useSheetDismiss — and the
 * surface is one level down where this cannot see it. Delegating is fine; what
 * is not fine is drawing text and rows straight onto nothing, which is what the
 * receipt picker did.
 */
const LAYS_OUT_ITSELF = /<(Text|Pressable|View|ScrollView|SheetScrollView|SectionList|FlatList)[\s>]/;

const bare = sheetUsers.filter((rel) =>
  sheetRegions(code(read(rel) ?? '')).some(
    (region) => LAYS_OUT_ITSELF.test(region) && !HAS_SURFACE.test(region),
  ),
);

if (bare.length) {
  fail(`${bare.length} sheet(s) render with no surface of their own`, [
    ...bare.map((f) => `  ${f}`),
    '',
    '<Sheet> gives you the scrim and the motion, never a fill — a menu and a',
    'bottom sheet want different ones. Without a GlassView, a Frosted, or a',
    'View with a backgroundColor, the sheet is transparent and whatever is',
    'behind it reads straight through the rows.',
  ]);
} else {
  console.log(`ok   all ${sheetUsers.length} sheets carry their own surface`);
}

/*
 * And the ones that list something have to be able to scroll it. A picker with
 * nine options ran the full height of the screen with the last rows
 * unreachable: the card can shrink — check above — but only if its content has
 * somewhere to shrink TO.
 */
const LISTING_SHEETS = [
  'components/overflow-sheet.tsx',
  'components/purchase-ledger.tsx',
  'components/staple-sheet.tsx',
  'components/purchase-sheet.tsx',
  'app/receipt/review.tsx',
];

const unscrollable = LISTING_SHEETS.filter((rel) => {
  const text = code(read(rel) ?? '');
  return !/<SheetScrollView/.test(text) || !/maxHeight:/.test(text);
});

if (unscrollable.length) {
  fail(`${unscrollable.length} listing sheet(s) can no longer scroll within a bound`, [
    ...unscrollable.map((f) => `  ${f}`),
    '',
    'A sheet that lists rows needs a SheetScrollView AND a numeric maxHeight on it.',
    'Without the cap the list grows until the screen clips it, and the rows',
    'past the fold cannot be reached at all.',
  ]);
} else {
  console.log(`ok   all ${LISTING_SHEETS.length} listing sheets scroll within a measured bound`);
}

/* ============== a screen inside a modal cannot use the app's toast ========= */

/*
 * ToastProvider renders its pill in the ROOT view, above the navigator. On iOS a
 * screen presented as `modal` or `fullScreenModal` is a separately presented
 * view controller drawn ABOVE that root, so a toast raised from one of those
 * screens is behind it and cannot be seen.
 *
 * It is not dropped, which is what made it baffling to report. It sits there
 * unseen for its three seconds, and if the screen is dismissed while the timer
 * is still running the pill appears over whatever is underneath — the message
 * arrives attached to the wrong screen, moments after the thing it describes.
 * Reported exactly that way: "I see the error message not when the upload
 * fails, but when I click cancel and go back to the main page."
 *
 * Three screens were doing it. The presentations are read out of the router
 * rather than listed here, so a screen that becomes a modal tomorrow is covered
 * without anyone remembering this file.
 */
{
  const layout = code(readFileSync(join(SRC, 'app', '_layout.tsx'), 'utf8'));
  const presented = [];
  for (const m of layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"([\s\S]*?)\/>/g)) {
    if (/presentation:/.test(m[2])) presented.push(m[1]);
  }

  /*
   * The read has to have worked, or the sweep below passes by finding nothing —
   * a rename of Stack.Screen or a change to how options are written would leave
   * this checking an empty list and saying so cheerfully.
   */
  if (presented.length < 5) {
    fail(`only ${presented.length} modal screens found in _layout.tsx`, [
      'The router is read for this, and the shape it is read from has changed.',
    ]);
  } else {
    const offenders = [];
    for (const name of presented) {
      for (const rel of [`${name}.tsx`, `${name}/index.tsx`]) {
        const file = join(SRC, 'app', ...rel.split('/'));
        if (!existsSync(file)) continue;
        if (/\buseToast\b/.test(code(readFileSync(file, 'utf8')))) offenders.push(rel);
        break;
      }
    }
    if (offenders.length > 0) {
      fail('a modal-presented screen still uses the app toast', [
        ...offenders.map((o) => `  src/app/${o}`),
        'Its messages render behind the screen and are only seen once it closes.',
        'Use components/screen-notice, which lives inside the screen instead.',
      ]);
    } else {
      console.log(`ok   none of the ${presented.length} modal screens use the app toast`);
    }
  }
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
