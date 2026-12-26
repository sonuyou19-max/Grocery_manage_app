/**
 * The camera side of receipt scanning.
 *
 * Three separate things, all of which fail quietly:
 *
 * 1. THE SIZE PICKER. `pickPictureSize` is the only reason a twelve-megapixel
 *    phone produces an image small enough to send. Both obvious wrong answers —
 *    take the first, take the largest — return a real string that looks like it
 *    worked, and the feature then fails at the till on a full trolley's receipt
 *    rather than in a test.
 *
 * 2. THE TWO CEILINGS. The device refuses an oversized image before uploading
 *    it, and receipt-scan refuses it again on arrival. Those are two copies of
 *    the same two numbers in two languages, and copies drift. Drift in the
 *    permissive direction (device ceiling above the function's) means every
 *    long receipt makes the round trip to be rejected.
 *
 * 3. THE CONSUMED HAND-OFF. `takeRun` empties the stash, which makes it wrong
 *    to call in a render body — the first paint gets the scan and every
 *    re-render after it gets null, so the screen blanks the moment anything
 *    changes. It is called inside a useState initialiser for exactly that
 *    reason, and that is the kind of line an unrelated cleanup removes.
 *
 * Run with `pnpm --filter mobile check:receipt-capture`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REPO = join(ROOT, '..', '..');

const read = (p) => readFileSync(p, 'utf8');

/*
 * Comments stripped, for every assertion that matches source text.
 *
 * This has now bitten twice in one day. check-safe-area tested a file for
 * `useSafeAreaInsets()` and passed against a component that had stopped calling
 * it, because that file's own doc comment says the name four times explaining
 * why it is used. Then the same thing here: `contentFit="contain"` is written
 * in the prose above the line it describes, so the assertion held while the
 * code said "cover".
 *
 * A well-commented file is exactly the file where this happens, and this
 * codebase is nothing but well-commented files. So the stripping is done once,
 * at the top, rather than remembered per assertion — an assertion that matches
 * the prose describing the code is not an assertion about the code.
 */
const codeOnly = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const capture = codeOnly(read(join(ROOT, 'src/lib/receipt-capture.ts')));
const run = codeOnly(read(join(ROOT, 'src/lib/receipt-run.ts')));
const screen = codeOnly(read(join(ROOT, 'src/app/receipt/capture.tsx')));
const review = codeOnly(read(join(ROOT, 'src/app/receipt/review.tsx')));
const fn = read(join(REPO, 'supabase/functions/receipt-scan/index.ts'));
const overlay = codeOnly(read(join(ROOT, 'src/components/scan-overlay.tsx')));

let failures = 0;
const ok = (name) => console.log(`  ✓ ${name}`);
const fail = (name, detail) => {
  failures += 1;
  console.error(`  ✗ ${name}`);
  if (detail) console.error(`      ${detail}`);
};
const assert = (cond, name, detail) => (cond ? ok(name) : fail(name, detail));

/* -------------------------------------------------- 1. the size picker --- */

console.log('\npickPictureSize');

/*
 * Loaded by evaluating the function's own source rather than importing it: the
 * module is TypeScript and this runs under bare node. The extraction is
 * anchored on the export and terminated on a line-start brace, which is why the
 * function must stay top-level and brace-terminated.
 */
const source = capture.match(/export function pickPictureSize[\s\S]*?\n}/);
if (!source) {
  fail('pickPictureSize is extractable', 'no top-level `export function pickPictureSize ... \\n}`');
} else {
  const body = source[0]
    .replace('export function', 'function')
    .replace(/: readonly string\[\]/, '')
    .replace(/, target = TARGET_LONG_EDGE\)/, ', target = 1600)')
    .replace(/: string \| null/, '')
    .replace(/: \{ size: string; longEdge: number \} \| null/, '');
  const pickPictureSize = new Function(`${body}; return pickPictureSize;`)();

  assert(
    pickPictureSize(['4032x3024', '1920x1080', '3264x2448', '640x480']) === '1920x1080',
    'takes the smallest size that still clears the target',
    'a larger one means uploading pixels the vision API discards',
  );

  assert(
    pickPictureSize(['1920x1080', '4032x3024']) === '1920x1080',
    'not simply the largest',
  );

  assert(
    pickPictureSize(['4032x3024', '1920x1080']) === '1920x1080',
    'not simply the first',
  );

  assert(
    pickPictureSize(['1080x1920']) === '1080x1920',
    'reads the long edge whichever way round it is printed',
  );

  assert(
    pickPictureSize(['640x480', '800x600']) === null,
    'null when nothing clears the target, so the camera keeps its own default',
  );

  assert(
    pickPictureSize(['nonsense', 'x', '1920x1080']) === '1920x1080',
    'skips sizes it cannot parse rather than guessing at them',
  );

  assert(
    pickPictureSize(['2048x1536'], 4000) === null,
    'honours an explicit target',
  );
}

/* ------------------------------------------------------ 2. the ceilings --- */

console.log('\nceilings agree with receipt-scan');

const num = (text, name) => {
  const m = new RegExp(`${name}\\s*=\\s*([\\d_]+)`).exec(text);
  return m ? Number(m[1].replace(/_/g, '')) : null;
};

const deviceChars = num(capture, 'MAX_IMAGE_CHARS');
const fnChars = num(fn, 'MAX_IMAGE_CHARS');
assert(
  deviceChars != null && deviceChars === fnChars,
  'MAX_IMAGE_CHARS matches the function',
  `device ${deviceChars}, receipt-scan ${fnChars}`,
);

const shots = num(capture, 'MAX_SHOTS');
const fnImages = num(fn, 'MAX_IMAGES');
assert(
  shots != null && shots === fnImages,
  'MAX_SHOTS matches the function’s MAX_IMAGES',
  `device ${shots}, receipt-scan ${fnImages}`,
);

const target = num(capture, 'TARGET_LONG_EDGE');
assert(
  target != null && target >= 1568,
  'TARGET_LONG_EDGE is at or above the vision API’s own resize threshold',
  `is ${target}; below 1568 hands the model an image already softened, and the first thing a receipt loses is its decimal points`,
);

const fallback = /FALLBACK_QUALITY\s*=\s*([\d.]+)/.exec(capture);
const quality = /CAPTURE_QUALITY\s*=\s*([\d.]+)/.exec(capture);
assert(
  fallback != null && quality != null && Number(fallback[1]) < Number(quality[1]),
  'the retry quality is lower than the first attempt',
  'a retry at the same quality produces the same oversized image, twice',
);

/* -------------------------------------------------------- the shot loop --- */

console.log('\ncapture screen');

assert(
  /tooLarge\(base64\)/.test(screen),
  'the shot is size-checked before it is kept',
  'without it an oversized image travels to the function to be refused there',
);

assert(
  /disabled=\{!ready \|\| busy \|\| full\}/.test(screen),
  'the shutter is held until onCameraReady',
  'takePictureAsync before the camera is ready throws on Android',
);

assert(
  /if \(!ready \|\| busy \|\| pending \|\| shots\.length >= MAX_SHOTS\) return;/.test(screen),
  'shoot() re-checks every condition itself',
  'the disabled prop is a hint; a double-tap that lands before the re-render is not. `pending` is the fourth: a second capture over a shot still waiting to be judged would silently discard the first',
);

assert(
  /onMountError=\{\(\) => setMountFailed\(true\)\}/.test(screen),
  'a camera that fails to mount falls back to an explanation',
);

/* --------------------------------------------------- 3. the hand-off ----- */

console.log('\nhand-off');

assert(
  /useState<ScanRun \| null>\(\(\) =>[^)]*takeRun\(\)\)/.test(review),
  'the review screen takes the run in a useState initialiser',
  'takeRun() empties the stash, so calling it in the render body blanks the screen on the second render',
);
/*
 * And it does not reach for the stash at all when reopening a SAVED receipt.
 *
 * The same screen serves both now. Taking the run unconditionally would empty
 * the stash on a route that has no use for it — so a shopper who opened an old
 * receipt while a fresh scan was still in flight would come back to a review
 * screen with nothing in it, and four photographs' worth of work gone.
 */
assert(
  /useState<ScanRun \| null>\(\(\) => \(amending \? null : takeRun\(\)\)\)/.test(review),
  '...and only on a fresh scan',
  'reopening a saved receipt would consume a scan that belongs to a different screen',
);

const takeRunBody = /export function takeRun[\s\S]*?\n}/.exec(run);
assert(
  takeRunBody != null && /pending = null/.test(takeRunBody[0]),
  'takeRun clears the stash',
  'a run left behind is a receipt somebody can land on and import twice',
);

/* ------------------------------------------------------ pipeline order --- */

console.log('\nrunScan order');

const at = (needle) => run.indexOf(needle);
assert(
  at('matchPurchases(') < at('matchResidue(') && at('matchPurchases(') > 0,
  'the free rungs run before the model is asked anything',
  'asking first spends money to be told what normalizeKey already proved',
);

assert(
  at('claimedIds(offline)') > 0 && at('claimedIds(offline)') < at('applyAiMatches('),
  'the model is told which list rows are already taken',
  'offering a spoken-for row invites the one answer that cannot be shown to be wrong',
);

assert(
  at('applyAiMatches(') > at('matchResidue('),
  'the model’s answers are folded in last, through applyAiMatches',
  'applyAiMatches is what stops a model overruling an exact-key match',
);

/* --------------------------------------- 3b. the shot, before it counts --- */

console.log('\nconfirm before keeping');

/*
 * A live camera preview cannot tell you whether the PRICES came out legible,
 * and that is the only property that matters — a blurred receipt looks exactly
 * like a receipt until the review sheet is full of nonsense, several seconds
 * and one vision call later. So the shot is held, looked at, and only then
 * counted.
 */
assert(
  /setPending\(\{ uri: photo\.uri, base64: upright \?\? base64 \}\)/.test(screen),
  'a shot is HELD, not appended',
  'appending straight from the shutter is what left a blurred frame undetectable until the scan came back',
);

assert(
  /const upright = await fit\(photo\.uri, photo\.width\);/.test(screen),
  'a photograph is turned upright before it is sent',
  'an iPhone stores it on its side with a note, and the reader is never shown the note',
);

assert(
  /const keep = \(\) => \{[\s\S]{0,200}setShots\(\(prev\) => \[\.\.\.prev, pending\]\)/.test(screen),
  'only Use photo appends it',
);

assert(
  /const retake = \(\) => \{[\s\S]{0,120}setPending\(null\)/.test(screen),
  'Retake discards it',
);

assert(
  /contentFit="contain"/.test(screen),
  'the confirm view shows the WHOLE frame',
  'cover would crop the edges off the thing being inspected, hiding the failure most likely to matter — part of the receipt outside the frame',
);

assert(
  /\{pending && !scanning && \(/.test(screen),
  'the confirm step yields to the scan overlay',
);

/* ----------------------------------------------- 4. the wait, while it waits */

console.log('\nwhile the scan runs');

/*
 * A vision call plus a matcher call is several seconds, and it used to be a
 * spinner inside a button over a live camera preview. The overlay shows the
 * shopper's OWN photograph with a line travelling down it, which does one thing
 * a stock animation cannot: it shows them WHAT is being read. The first test
 * shot of this whole feature was a photograph of a sofa.
 */
assert(
  /\{scanning && \(\s*<ScanOverlay/.test(screen),
  'the scan is covered by the overlay for its whole duration',
);

assert(
  /uris=\{shots\.map\(\(s\) => s\.uri\)\}/.test(screen),
  'the overlay shows EVERY shot, not just the first',
  'a long receipt is up to four photographs; showing shots[0] alone left three quarters of what was being read invisible, and a bad fourth frame hidden until the review sheet',
);

assert(
  /setShown\(\(i\) => \(i \+ 1\) % uris\.length\)/.test(overlay),
  'the preview steps through them',
);

assert(
  /if \(uris\.length < 2\) return;/.test(overlay),
  'a single shot does not cycle',
  'a timer running against a static image is just a timer',
);

assert(
  /uris\[shown % uris\.length\]/.test(overlay),
  'the index wraps rather than trusting it is in range',
  'an index past the end blanks the frame, which looks exactly like a failed scan',
);

const runSrc = read(join(ROOT, 'src/lib/receipt-run.ts'));

assert(
  /onPhase\?\.\('reading'\)/.test(runSrc) && /onPhase\?\.\('matching'\)/.test(runSrc),
  'both phases are announced by the work itself',
);

assert(
  /if \(left\.length > 0\) onPhase\?\.\('matching'\)/.test(runSrc),
  'the matching phase is claimed ONLY when there is something to match',
  'a receipt the free rungs settled entirely never enters that phase, and saying it had would be the invented-progress problem the two-phase design exists to avoid',
);

assert(
  !/setTimeout|setInterval/.test(runSrc),
  'no phase is advanced on a timer',
  'a timed caption reads "almost done" over a request that has not returned — the one thing a progress display must never do',
);

assert(
  /useReducedMotion\(\)/.test(overlay) && /reduced\s*\?/.test(overlay),
  'the sweep honours Reduce Motion',
  'this is the app’s first animation that never stops on its own, which is exactly what that setting is for',
);

assert(
  /cancelAnimation\(travel\)/.test(overlay),
  'the loop is cancelled when the overlay goes',
  'withRepeat(-1) with no teardown keeps running after unmount',
);

assert(
  !/require\(['"]\.\.\/\.\.\/assets|\.gif['"]/.test(overlay),
  'no image asset was added for this',
  'a GIF or Lottie file would be a bundled asset at best and a native dependency at worst — the feature stays shippable over the air',
);

/* ------------------------------------------ one screen at a time --------- */

/*
 * Three screens live in this file — the camera, the confirm, and the scan
 * progress — and the last two are absoluteFill. They are rendered BEFORE the
 * camera's chrome, so painting order puts the chrome on top of both unless
 * something stops it.
 *
 * Nothing did. The capture hint landed on top of "Can you read the amounts?" as
 * one unreadable line of two sentences, and the Scan button sat over "Use
 * photo" — two overlays and three sets of controls all live at once, with the
 * wrong one reachable.
 *
 * Asserted structurally, because nothing about it can be observed from the
 * outside: every piece drew correctly, in the wrong place, on top of a screen
 * that had replaced it.
 */
{
  const chrome = screen.indexOf('<Safe style={styles.overlay}>');
  /*
   * `fromCamera &&` is part of the guard now, and that is not cosmetic: without
   * it the gallery and PDF sources fell through to this same overlay, drawing
   * the capture hint and the shutter over a black screen with no camera behind
   * it. The anchor moved with the fix rather than being loosened around it.
   */
  const guard = screen.indexOf('{fromCamera && !pending && !scanning && (');
  assert(guard > 0, 'the camera chrome is guarded');
  assert(guard > 0 && guard < chrome, '...and the guard comes before it');

  /*
   * Both screens it defers to are full-screen, which is the reason the guard
   * has to exist at all. If either stopped covering the screen, the guard would
   * be hiding controls for no reason.
   *
   * `absoluteFill`, not `absoluteFillObject`: React Native 0.86 removed the
   * latter and made the former the plain object it used to be a registered id
   * for. Both spellings mean the same thing here — a spread — and only one of
   * them still exists.
   */
  assert(
    /confirmRoot: \{ \.\.\.StyleSheet\.absoluteFill\b/.test(screen),
    'the confirm screen fills the screen',
  );
  assert(
    /root: \{\s*\.\.\.StyleSheet\.absoluteFill\b/.test(overlay),
    'the scan screen fills the screen',
  );

  // Each screen carries its own hint, and only one is ever mounted — which is
  // what stops two sentences sharing a line.
  /*
   * Each screen carries its own hint and only one is ever mounted, which is what
   * stops two sentences sharing a line.
   *
   * Against the guarded REGION, not against the guard's position: ConfirmShot is
   * declared below the component, so "before the guard" is false for it and the
   * first version of this failed on correct code.
   */
  /*
   * The region ends where its own braces balance, not at a chosen string.
   *
   * This has now been anchored to text twice and broken twice. First on
   * `'      )}'`, which also occurs inside `'          )}'` — the thumbnail
   * strip's closing brace — so the region ended a third of the way through and
   * the assertion below silently tested the wrong span. Then on
   * `'\n      )}\n    </View>'`, which assumed the camera guard was the LAST
   * thing in the component; adding a notice layer after it moved that anchor
   * and this file failed on correct code.
   *
   * Counting braces from `{fromCamera && …` needs no such assumption. It is the
   * same fix, for the same reason, as the paren counting in check-range-cards.
   */
  const guardEnd = (() => {
    let depth = 0;
    for (let i = guard; i < screen.length; i += 1) {
      if (screen[i] === '{') depth += 1;
      else if (screen[i] === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  })();
  const inGuard = (needle) => {
    const at = screen.indexOf(needle);
    return at > guard && at < guardEnd;
  };
  assert(guardEnd > guard, 'the guarded region was found');
  assert(inGuard("t('receipt.hint'"), 'the camera hint is inside the guard');
  assert(!inGuard("t('receipt.checkShot')"), 'the confirm hint is not');

  /*
   * EVERY Scan button, not the first one found.
   *
   * This was `inGuard("t('receipt.scan')")`, and `indexOf` finds the first
   * occurrence — which was fine while the camera owned the only one. The
   * gallery body has its own now, earlier in the file, so the assertion
   * silently changed subject: it started testing whether the GALLERY's button
   * sits inside the CAMERA's guard, which it does not and must not.
   *
   * The property was never "the first one is in the camera's region". It is
   * that no Scan button draws over the confirm or progress screens — so each
   * one has to sit inside the guard of the body it belongs to, and both bodies
   * are guarded on `!pending && !scanning`.
   */
  const scanButtons = [...screen.matchAll(/t\('receipt\.scan'\)/g)].map((m) => m.index);
  const galleryGuard = screen.indexOf('{!fromCamera && !pending && !scanning && (');
  const stray = scanButtons.filter(
    (at) => !(at > guard && at < guardEnd) && !(at > galleryGuard && at < guard),
  );
  assert(
    scanButtons.length === 2,
    'both bodies have a Scan button',
    'The camera has one and the gallery has one; a missing one is a screen holding photographs it cannot send.',
  );
  assert(
    stray.length === 0,
    'every Scan button sits inside its own guard',
    'One outside would draw over the confirm step or the progress overlay, which is what this whole section is about.',
  );
}

/* ------------------------------- the matcher is not on the critical path -- */

/*
 * The review sheet has everything it displays the moment the READ comes back:
 * the lines, the prices, the totals, and whatever normalizeKey settled for
 * free. The AI matcher is a second round trip that cannot even start until then,
 * and awaiting it meant the shopper watched a progress screen through a whole
 * extra call to learn which of two rows the chocolate belonged to.
 *
 * So it is started and not awaited. Which makes the merge the delicate part:
 * an answer composed BEFORE the sheet existed must never undo an edit made
 * after it.
 */
{
  const runSrc = codeOnly(read(join(ROOT, 'src/lib/receipt-run.ts')));
  const reviewSrc = codeOnly(read(join(ROOT, 'src/app/receipt/review.tsx')));
  const merge = codeOnly(read(join(ROOT, 'src/lib/receipt-review.ts')));

  assert(!/await matchResidue\(/.test(runSrc), 'the run does not await the matcher');
  assert(/settle: Promise<Map<string, MatchOutcome>>/.test(runSrc), '...it hands back a promise instead');
  assert(/matches: offline, settle/.test(runSrc), '...and the offline answers immediately');
  // matchResidue already answers [] on every failure; this covers the rest.
  assert(/\.catch\(\(\) => offline\)/.test(runSrc), 'a failed match degrades to the offline half');

  assert(/run\.settle\.then\(/.test(reviewSrc), 'the review folds them in when they land');
  assert(/mergeLateMatches\(prev, matches\)/.test(reviewSrc), '...through the guarded merge');
  // A setState after the import has navigated away is a warning at best.
  assert(/if \(alive\) setDecisions/.test(reviewSrc), '...and never after the screen has gone');

  /*
   * The two refusals. Without the first, a late answer overwrites an assignment
   * the shopper made by hand; without the second it can move a claim off the
   * line they just put it on, because `assign` moves rather than duplicates.
   */
  assert(
    /if \(!current \|\| current\.itemId != null\) continue;/.test(merge),
    'an assigned purchase is left alone',
  );
  assert(
    /if \(taken\.has\(m\.itemId\)\) continue;/.test(merge),
    '...and a row already spoken for is not handed out twice',
  );
}

/* --------------------------------------------- the read has a deadline --- */

/*
 * There was no timeout on the scan, which does not mean "wait forever" — it
 * means whatever the platform decides. The function's log showed what that
 * looked like from the other end: booted, then `shutdown ... reason: EarlyDrop`
 * ninety-three seconds later with 204ms of CPU used. EarlyDrop is the runtime
 * saying the caller went away: the phone had hung up on a read still being
 * written, the shopper saw a failure with no reason, and tried again.
 */
{
  const lib = codeOnly(read(join(ROOT, 'src/lib/receipt.ts')));
  assert(/const SCAN_TIMEOUT_MS = /.test(lib), 'the read has a stated deadline');
  assert(/signal: abort\.signal/.test(lib), '...and the request actually carries it');
  /*
   * Aborted, not raced. A race leaves the request running and the phone still
   * uploading megabytes for an answer nobody will read — and never tells the
   * server to stop.
   */
  assert(/new AbortController\(\)/.test(lib), '...by aborting rather than racing');
  // Cleared on every path. A two-minute timer left armed on a scan that
  // finished in twenty seconds fires an abort nobody is listening to.
  assert(/\} finally \{[\s\S]{0,400}clearTimeout\(timer\)/.test(lib), '...and the timer is always cleared');
  // A ceiling for the pathological case, not a target. Below a minute would
  // fail reads that were going to arrive.
  {
    const ms = Number((lib.match(/const SCAN_TIMEOUT_MS = ([\d_]+)/) ?? [])[1]?.replace(/_/g, ''));
    assert(ms >= 60_000 && ms <= 180_000, 'the deadline is generous but bounded');
  }
}

/* ------------------------------------- the server times its own read ----- */

/*
 * The summary at the end of receipt-scan never printed for the invocation that
 * mattered, because the function was terminated mid-await. A measurement that
 * survives only the runs which succeed cannot explain the ones that do not.
 */
{
  const fn = codeOnly(read(join(REPO, 'supabase/functions/receipt-scan/index.ts')));
  assert(
    /at: 'receipt-scan\.read'/.test(fn),
    'the read is logged the moment it lands, not only at the end',
  );
  const readLog = fn.indexOf("at: 'receipt-scan.read'");
  const retry = fn.indexOf('worthRetrying');
  assert(readLog > 0 && readLog < retry, '...before anything else can fail');
}

/* ------------------------------------------------------------------------ */

/* -------------------------------------------------------------------------- */
/* The gallery screen is a screen, not a leftover                              */
/* -------------------------------------------------------------------------- */

/*
 * Two faults, one screenshot: the Scan button's label sat edge to edge in a
 * capsule barely wider than the word, and a third of the screen was empty
 * between the chosen photograph and that button.
 *
 * Both come from laying a stretched design out in a CENTRED column. A centred
 * column sizes every child to its own content, so the action shrink-wrapped to
 * its label; and React Native's base style for a HORIZONTAL ScrollView carries
 * `flexGrow: 1`, so the strip of chosen photos took every spare pixel of height
 * and pushed the button to the floor. The empty state, which has no strip,
 * centred perfectly — that difference is what named the cause, and it is why
 * these are asserted rather than described.
 */
const buttonStyle = codeOnly(read(join(ROOT, 'src/components/form.tsx')));
assert(
  /button:\s*\{[^}]*paddingHorizontal:/.test(buttonStyle),
  'PrimaryButton keeps room around its label',
  'Without it a button in a centred column is exactly as wide as its text, and the label reads as clipped.',
);

assert(
  /pickStrip:\s*\{[^}]*flexGrow:\s*0/.test(screen),
  'the chosen-photos strip does not grow',
  "A horizontal ScrollView is flexGrow: 1 by default, so in a column it eats the screen's height.",
);

/*
 * The action spans the column in BOTH branches. One of the two getting it is
 * the likely half-fix: they are the same control, one screen apart, and only
 * the second one was in the screenshot.
 */
{
  const wrapped = (screen.match(/<View style=\{styles\.pickAction\}>/g) ?? []).length;
  const buttons = (screen.match(/<PrimaryButton\b/g) ?? []).length;
  assert(
    wrapped === 2 && buttons >= 3,
    `both pick actions span the column (${wrapped} wrapped of ${buttons} buttons on the screen)`,
    'Choose and Scan are the same control on two branches; wrapping one leaves the other shrink-wrapped.',
  );
  assert(
    /pickAction:\s*\{[^}]*alignSelf:\s*'stretch'/.test(screen),
    '...and the wrapper is what stretches it',
    'pickAction must carry alignSelf: stretch, or wrapping the button changes nothing.',
  );
  assert(
    /pickBody:\s*\{[^}]*width:\s*'100%'/.test(screen),
    '...against a column that has a width to span',
    "A content-width column is as wide as its widest child, so 'stretch' would still be the label's width.",
  );
}


/*
 * The phone must not fall asleep in the middle of a scan.
 *
 * A read takes the better part of a minute; the common auto-lock is thirty
 * seconds. Locking suspends the JS thread and the upload in flight dies with
 * it — while the model call it abandoned runs to completion and is paid for. A
 * missing line here is not a slower feature, it is one that charges for
 * nothing and asks the shopper to start again.
 *
 * shop/[id].tsx has held this for the same reason since it was written, which
 * is why the import resolves without a direct dependency: expo ships it.
 */
assert(
  /import \{ useKeepAwake \} from 'expo-keep-awake'/.test(screen) && /^\s*useKeepAwake\(\);/m.test(screen),
  'the capture screen keeps the phone awake',
  'Without it a 47-second scan loses to a 30-second auto-lock, after paying for the read.',
);


/* -------------------------------------------------------------------------- */
/* A read that finishes without us must not be lost                            */
/* -------------------------------------------------------------------------- */

/*
 * "The screen goes off after a few seconds and scanning stops. The user has to
 * restart it again and it spends tokens as well."
 *
 * The upload dies when the JS thread is suspended. The FUNCTION does not know:
 * it finishes the read, is billed for it, and answers into a socket nobody is
 * listening to. Three things have to hold for that to be survivable, and each
 * is useless without the other two.
 */
const jobs = codeOnly(read(join(REPO, 'supabase/functions/_shared/scan-jobs.ts')));
const key = codeOnly(read(join(ROOT, 'src/lib/scan-key.ts')));

/*
 * ONE implementation of the key, on the device.
 *
 * The client must know the name before it sends, because a name that only
 * arrives in the response is no use when the response is what went missing. A
 * server-side copy of the recipe would be a second thing to keep in step, and
 * the one thing this value must never do is differ between two attempts at the
 * same receipt — the same hazard fingerprint() is commented about, one layer up.
 */
assert(
  /export function scanKey\(/.test(key) && !/scanKey\s*=\s*[`'"]/.test(fn),
  'the scan key is derived on the client and only there',
  'The function must store the key it is given, never compute one of its own.',
);
assert(
  !/expo-crypto|crypto\.subtle/.test(key),
  '...without a native crypto module',
  'This ships over the air; a new native dependency would need a new binary first.',
);
assert(
  /\$\{what\}\|\$\{language\}/.test(key),
  '...and the language is part of it',
  'The read carries `translated`. Serving a Dutch reader an English one is the same receipt in the wrong language.',
);

/*
 * The answer is filed INSIDE waitUntil. Started-but-not-awaited is exactly the
 * write that never lands, on the one invocation that needed it: a request whose
 * client has hung up can be torn down the moment it returns.
 */
assert(
  /if \(runtime2\?\.waitUntil\) runtime2\.waitUntil\(filed\);/.test(fn) &&
    /writeJob\(caller, scanKey, 'done'/.test(fn),
  'a finished read is filed before it is returned',
  'Without waitUntil the write races the teardown of a request nobody is waiting on. ' +
    'Matched as the GUARDED CALL, not as a mention of waitUntil: the first version ' +
    'of this passed with the call sitting inside `if (false)`.',
);

/*
 * And a repeat of the same scan is answered from that row rather than re-read.
 * This is the half that stops the double charge; the one above is the half that
 * makes it possible.
 */
assert(
  /if \(job\?\.status === 'done'\)/.test(fn) && /at: 'receipt-scan\.cached'/.test(fn),
  'a repeat of the same scan is served without calling the model',
  'The saving is that the model is not called at all — and the log says when that happened.',
);

/*
 * A poll carries a key and NOTHING else, so it has to be answered before the
 * validation that refuses a caller who sent neither images nor a document. It
 * is not that caller: it sent them a minute ago.
 */
{
  const poll = fn.indexOf("body?.poll === true");
  const validation = fn.indexOf("if ((images && document) || (!images && !document))");
  assert(
    poll > 0 && validation > 0 && poll < validation,
    'a poll is answered before the both-or-neither refusal',
    'Otherwise every resume is rejected as a request with no receipt in it.',
  );
}

/*
 * A `running` row has to expire. There is no process to ask whether an
 * invocation is alive, so a row left behind by one that was torn down mid-read
 * would answer 202 for ever and no retry could ever start.
 */
assert(
  /staleMinutes = STALE_MINUTES/.test(jobs) && /age > staleMinutes/.test(jobs),
  'a running job that died is not running for ever',
  'Without an age check a torn-down read blocks every later attempt at that receipt.',
);

/*
 * None of this may fail a scan. A cache that is down is a lost saving; a cache
 * that throws is a lost receipt.
 */
{
  const guarded = (jobs.match(/} catch \{/g) ?? []).length;
  assert(
    guarded >= 3,
    `every job write is allowed to fail quietly (${guarded} guarded)`,
    'readJob, writeJob and sweepJobs each answer "no row" rather than throwing into the scan.',
  );
}


/*
 * Four refusals, four pieces of advice. "Try a clearer photo" answered all of
 * them, including an overloaded AI and a used-up day, and people re-photographed
 * receipts there was nothing wrong with.
 */
console.log('\nadvice when a scan fails');
{
  const app = read(join(REPO, 'apps/mobile/src/app/receipt/capture.tsx'));
  const body = /function refusedMessage\(status: number\): string \| null \{([\s\S]*?)\n\}/.exec(app)?.[1];
  const advise = new Function('status', body ?? 'return undefined');
  const table = /const REFUSALS = \{([\s\S]*?)\} as const;/.exec(fn)?.[1] ?? '';
  const told = Object.fromEntries(
    [...table.matchAll(/(\w+): \{ status: (\d+)/g)].map(([, why, status]) => [why, advise(Number(status))]),
  );
  const want = { busy: 'receipt.scanBusy', too_long: 'receipt.scanTooLong', unreadable: null };
  const expect = (name, good, detail = '') => (good ? ok(name) : fail(name, detail));
  expect('the server gives three reasons, each with its own advice',
    JSON.stringify(told) === JSON.stringify(want), JSON.stringify(told));
  expect('a used-up day says so', advise(429) === 'receipt.scanLimit');
  expect('a missing function is not blamed on the photo', advise(404) === 'receipt.scanBusy');
}

if (failures > 0) {
  console.error(`\n✗ ${failures} check${failures === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\n✓ receipt capture checks passed');
