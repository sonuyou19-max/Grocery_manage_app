# Korb — Feature Roadmap (post-v1.0)

Phased plan for the seven features agreed after the first store-ready build.
This is the living tracker: check items off as they ship, and don't start a
wave until the previous one is verified on a real build.

## Guiding principles (the "everything stays connected" rule)

Korb's value is one connected loop, not a bag of features:

```
lists → check-offs teach the pantry → pantry predicts low items
      → predictions flow back into lists → prices/stores enrich items
      → household shares all of it → insights read the whole spine
```

Every feature below **reads from or writes to the existing stores** — it never
introduces a parallel, independently-tracked data store. Concretely:

- **Single source of truth per concept:** grocery data lives in `store/groceries`,
  learning in `store/pantry-intel`, sharing in `store/household`, store
  preferences in `lib/store-prefs`, category learning in `lib/categorize`.
  New behaviour extends these; it does not shadow them.
- **Local + cloud parity:** lists exist in two modes — on-device and cloud
  (household). Any new item field must be handled in **both** the local store
  *and* the Supabase schema, or the feature silently breaks for one kind of user.
- **Every schema change is a new migration** (next is `0046_`; the latest are
  0042–0045: join requests, join signals, the device-token RPC and receipt scan
  jobs. `0031` is a deliberate gap — its "Don't predict" migration was
  reverted), never an edit to an existing one. Add RLS for anything
  household-shared. `pnpm --filter mobile check:migrations` guards the ledger.
- **The dead-end rule** (learned from the edit-mode bug): any UI mode that hides
  the primary action must keep an always-visible exit.
- **Definition of done per feature:** typecheck clean → Android bundle exports →
  verified on a real build (Appetize/emulator) → local *and* cloud paths both
  work → committed and pushed.

## Baseline

- **v1.0 candidate:** commit on `claude/grocery-tracker-mvp-d2a6ch` at the time
  the current APK is verified working. Once confirmed, tag it `v1.0-rc1` as the
  always-shippable fallback while these features are in flight.
- Features layer on top in waves; the branch should return to a
  typecheck-clean, bundle-clean state after **every** commit so a release is
  always possible.

## What already exists (so we extend, not rebuild)

| Area | Already in place | The actual gap |
|---|---|---|
| Pantry snooze/learning | `pantry-intel`: `markAlmostOut`, `markStillGood`, `snoozeUntil`, `useVibeDeck` (home-screen vibe card) | Those actions aren't surfaced on the **Pantry tab** rows |
| Insights | `insights.tsx`: basket balance, staples, spend total, spend-by-category, per-store spend, cheaper-elsewhere, weekly spend trend + price changes, weekly recap | — |
| Categorisation memory | `lib/categorize`: on-device keyword + learned name→category cache | No learned **usual quantity / unit / store** per item |
| Store prefs | `lib/store-prefs`: ordered store options, `recordStoreUse` | — |
| Item schema | `Item`: name, category, quantity, unit, priceCents, store, checked, claimedBy/claimedAt; pantry stats carry keepStocked + cadenceDays; purchases logged to `price_entries` | — |

---

## Status

- **Baseline:** `v1.0-rc1` = commit `5b01346` (verified on device; tag push is
  blocked by the sandbox proxy, so this hash is the fallback reference).
- **Wave 1 — ✅ complete** (test all three in one build): #3 per-item memory,
  #1 pantry swipe rows, #4a store price intelligence.
- **Wave 2 — ✅ complete:** #2 weekly-list builder, #6 shopping mode.
- **Accepted — multiple households per user.** One user, several households
  ("Home", "Office"), switched from the dashboard, with lists, pantry, Vibe
  Check and Insights all scoped to the active one. Design in
  `MULTI_HOUSEHOLD_DESIGN.md`. Needs **no schema change** — the database was
  built this way and one client line (`.limit(1)`) enforces the current limit —
  so it needs no migration and does not have to precede launch or Wave 3.
  - Rejected alternative: `PER_LIST_ACCESS_DESIGN.md` (per-list ACLs +
    event-sourced pantry). Kept for its reasoning.
- **Wave 3 — ✅ complete, not yet device-verified:** #4b price history
  (0013), #7a recurring-staple cadence (0014), #5 live household shopping
  (0015). All three are household-scoped, so multi-household came free.
- **Wave 4 — still open:** #7b auto-restock push reminders. The native groundwork
  now exists (`expo-notifications` in the binary, `lib/push.ts`, device tokens
  via the 0044 RPC), but it currently only sends **household join** notices.
  Restock reminders still need scheduling and their own permission moment.
- **i18n — ✅ complete, not yet verified on a real build.** Six languages, the
  localized recap, and the layout pass have all passed typecheck + Android
  bundle, but none of it has been seen on a device yet.
- **Since the waves (late July → early October 2026)** — the work below was not
  in the original seven-feature plan. See "Shipped since the waves" for details.
  Korb Plus, purchase log as source of truth, AI recipe import, Climate Mix and
  seasonality, receipt scanning, household join approval, storage tips, a
  motion/sheet system, and Expo SDK 57.

## Shipped since the waves (last updated 2026-10-17)

Same convention as above: "shipped" means committed with `check:all` covering
it, not necessarily seen on a device.

- **Purchase log is the spine (0020, 0023, 0029–0030, 0036).** Insights and
  Pantry now read a transaction log instead of live list rows. Pantry stats are
  derived from that log, with correction windows so an untick really undoes a
  tick, including its effect on the burn rate. Checked items carry a structural
  `checked_at`, and yesterday's shop is swept off the list. Pack counts are
  recorded, so you enter the price of one pack and the app multiplies. Guests
  keep only the log; Pantry and Insights need an account, and a guest's
  history carries over when they sign up.
- **Shared item lexicon (0019, 0021, 0032, 0035).** An item's emoji, unit, food
  group and canonical key are learned once and reused for everyone. 646 grocery
  terms are categorised on-device in all seven languages, plurals count as the
  same item, and one rule decides "is this the same item" (0018 blocks
  duplicates).
- **Korb Plus (0024–0028).** The paywall uses RevenueCat, and `billing-webhook`
  grants the entitlement. The free tier has a five-week history window; Plus
  gets twelve months. `lib/plus-pillars.ts` is the single list of Plus features,
  grouped under three pillars: spend less, save time, eat better.
  `check:plus-gate` makes sure the paywall, the Plus card and the Terms all
  agree. There is also a household limit, and the receipt archive is behind
  Plus.
- **AI cost control (0022).** AI spend is capped in money per user, with a
  ceiling across all users, on top of the per-IP rate limits. Tokens are logged
  for every scan.
- **My recipes (0053).** An import is kept, for the household: ingredients, link
  and steps. A website's steps are shortened by `recipe-steps` and checked in
  code (`_shared/recipe-steps.ts`): when a number, a time or an ingredient does
  not match, the app shows the link and no steps. Pasted text keeps its own
  words. Cooking goes step by step with timers, and ends with what was used up.
- **AI recipe import.** Import from a link (YouTube descriptions included) or
  pasted text. The recipe is scaled and checked against the pantry. The list is
  segmented in code rather than by the model, the source language is enforced,
  and the import is a Plus feature with its own call cap.
- **Sustainability: Climate Mix and seasonality (0027, 0033–0035).** Each item
  gets an impact band. The Climate Mix page is scored from the purchase log and
  offers lower-impact swaps (`suggest-swaps`); swaps are scored on the
  substitute and matched on the item's form. "In season now" follows the
  user's own region, and the biggest lever is named in the weekly recap.
- **Insights and Pantry redesign.** Pantry mix donut, a basket breakdown page,
  per-unit "cheaper elsewhere", heavy hitters, a stock gauge on each pantry card,
  and "Stopped buying" as a resting state with Undo. Swiping "still good" now
  pauses the item instead of teaching the model (49ca495). Each pantry item has
  a home list shared across the household (0037) and a storage tip (0040):
  hand-written for common items, AI for the long tail.
- **Receipt scanning (0038, 0039, 0041, 0045).** Covers capture (camera, gallery,
  or a PDF the shop emailed), `receipt-scan` extraction, `receipt-match` against
  list rows, a review sheet, and import into the purchase log. The work since
  has been about not lying:
  arithmetic guards on subtotals, discounts and weighed lines; a re-read when a
  whole line or a pairing is wrong; decimal marks taken from the receipt's
  country; savings lines and trailing minus signs; and no lexicon learning
  from a receipt that does not add up. Scans run as server-side jobs, so a read
  survives the phone sleeping or leaving the app. Receipts are kept and can be
  reopened and corrected, including the header (shop and date).
- **Households: joining is the owner's decision (0042–0044).** An invite code
  now creates a request that the owner must approve. The old `join_household`
  path is closed. Push notifications (`notify-join`) fire only at the two
  moments someone is waiting on someone else: a new request for the owner, and
  the answer for the requester. Multi-household switching also shipped
  (8512ecd).
- **Interaction and platform.** One `<Sheet>` for every dialog, a motion
  vocabulary enforced by `check:motion`, coach marks on real rows instead of a
  card-deck tour, a five-slot nav with a central create button, and a new
  basket logo and app icon. The app moved to Expo SDK 57, because iOS Expo Go
  only runs the newest SDK. OTA updates are published with
  `pnpm run update:preview`, and `scripts/reinstall.mjs` does a portable clean
  reinstall.
- **Release plumbing.** Email via Resend works (DNS postmortem in `RELEASE.md`),
  Sentry is wired, and the store listing and data-safety answers now cover the
  paid tier in all seven languages.

**Still open across all of this:** device verification on a real build (the
backlog of "not yet device-verified" items keeps growing), #7b restock
reminders, native review of the translations, and professional review of the
legal texts.

## TOP PRIORITY — Internationalization (i18n) for all of Europe

Goal: available in every European language, starting with the EU's 5 largest by
native speakers (**de, fr, it, es, pl**) + **nl** (home market); English is the
source/fallback. First launch asks **region → language**; both changeable later
in Settings.

- **Phase 1 — foundation ✅ (in progress → done this commit).** `i18n-js` engine
  (`src/i18n/`: `languages.ts`, `regions.ts` with locale-aware `formatMoney`,
  per-language locale files, `index.ts`). `LocaleProvider` (`store/locale.tsx`)
  persists `{region, language}`, gates first launch on a two-step region→language
  chooser (`components/locale-setup.tsx`, previews the picked language), exposes
  `useT()` / `money()`. Wired at root. First strings extracted as proof: tab bar
  + home greeting/subtitle.
- **Phase 2 — Settings + string extraction (next).** Add Region/Language rows to
  Settings (reuse LocaleSetup). Then extract remaining UI strings screen by
  screen into locale keys: lists, list detail, pantry, insights, vibe-check,
  settings, sign-in/household, item sheet, quick-add, weekly builder, shopping
  mode, empty states, alerts, category labels, relative-time phrases. Swap
  `euros()` for `money()`.
- **Phase 3 — translations + polish ✅ (except where noted).** All six locales
  are complete (275 keys + 8 plural groups each); no language relies on the
  English fallback. Polish gets a registered CLDR plural rule (one/few/many).
  `pnpm --filter mobile check:locales` guards key parity, per-language plural
  categories, and `%{placeholder}` integrity. The AI weekly recap is generated
  in the reader's language (migration 0011 adds `household_recaps.language`).
  Text-expansion pass done: sign-in actions wrap, the lists header hint
  shrinks, tab labels scale down. Store listings translated in
  `docs/store/texts`.
  - **Still open — native review.** Every locale is an AI draft. Worth a
    native read-through before launch, especially store titles/subtitles,
    which are hard to change later.
  - **Still open — legal translations.** Deliberately not machine-translated:
    they are binding texts and the English source itself still awaits
    professional review, so translating now means redoing all six once
    counsel edits the English. Both documents carry a "Language" clause
    making English authoritative, and `legalDoc()` in `lib/legal.ts` serves a
    per-language translation as soon as one is dropped into
    `LEGAL_TRANSLATIONS`, falling back to English until then.
- Notes: pure-JS so far (no rebuild); `expo-localization` optional later to
  pre-select the device language. Category *keywords* stay English but the AI
  categorizer already handles other languages, so items still classify.

## Deferred fixes — ✅ all three shipped (not yet device-verified)

Implemented as agreed; the original specs are kept below for reference.

1. **Revive instead of skip.** `addOrReviveItem` on the groceries store (both
   the local and cloud providers) branches on the existing row: unchecked →
   leave it, checked → un-tick it back to "to buy", absent → add fresh. The old
   "is the name already here?" guard that silently skipped the add is gone from
   both the Pantry swipe and the Vibe Check deck. Un-ticking goes through the
   store, not the screens' check handler, so it never logs a purchase.
2. **Checked items no longer suppress suggestions.** The same blind spot existed
   in *three* places, all fixed: the weekly builder's `excludeKeys`
   (`app/(tabs)/index.tsx`), `useVibeDeck` (`store/pantry-intel.tsx`), and the
   deck's own `validKeys` (`app/vibe-check.tsx`). Only unchecked rows count as
   "already queued".
3. **Per-item home list.** `lib/item-home-list.ts` (AsyncStorage + in-memory +
   hydrate at startup) maps normalized name → list id; every add path in both
   providers records it, so last-add wins. `lib/use-home-list-add.ts` is the
   shared routing used by both surfaces: home list still live → add silently +
   toast; no home, deleted list, or local↔household id mismatch → the
   ListPickerSheet, and the chosen list becomes the new home. `deleteList`
   forgets the homes it owned. New `components/toast.tsx` (fade in/out, 2s,
   replaces rather than stacks).
   - The Vibe Check's global destination pill was removed: with per-item
     routing a single "adding to X" chip would have been wrong.
   - Weekly builder unchanged — it keeps its one-destination picker.

## Loyalty cards — ✅ shipped (not yet device-verified)

A wallet icon on the dashboard opens a stack of the user's supermarket cards.
Adding one asks **which shop first**, then offers live camera scan, screenshot
import, or manual entry, and finishes on a confirm step showing the re-drawn
code beside the number.

The decisions worth remembering:

- **Store the number, not the photo.** A photograph of a card fails at the till
  often enough to be embarrassing — glare, crop, focus, screen dimming. We decode
  to `{symbology, value}` and re-draw the barcode ourselves as vectors, which is
  full-contrast and sharp at any size, with the number printed underneath so a
  cashier can key it in if the scanner still refuses. `lib/barcode.ts` is a pure
  encoder (EAN-13/8, UPC-A, Code 128, ITF); QR goes through
  `react-native-qrcode-svg`.
- **Device-only, per user, sign-in required.** Never synced to Supabase, and
  keyed by user id so a partner sharing the same phone and household cannot see
  them. Cards are the one feature that needs an account, unlike lists: without a
  user there is only a single "this device" bucket, which on a shared phone is
  exactly the leak the per-user rule exists to prevent. So **a user id is the
  only thing that produces a storage scope** — no anonymous bucket exists, which
  makes the rule structural rather than a UI convention. Also enforced: one
  storage key per user (another user's cards are never read into memory), the
  scope is an explicit argument instead of module state, and reads are gated on
  the loaded scope matching the requested one. `undefined` distinguishes "auth
  still resolving" from "signed out", so the wallet shows a spinner rather than
  flashing a sign-in prompt at someone who already is.
  `wipeLoyaltyCards` runs on account deletion.
- **Case is preserved.** Code 128 Code B is case-sensitive, so upper-casing a
  card number would encode a *different* value — a barcode that scans cleanly as
  the wrong account. Spaces always go; dashes only when the remainder is purely
  numeric. QR payloads are kept byte-for-byte.
- **Gallery import fails softly.** `scanFromURLAsync` reads only QR codes on
  iOS and wants the barcode to fill the frame on Android (plus a known release
  -build crash, expo#35011), so it is wrapped and drops into manual entry with
  an explanation rather than dead-ending.
- **`pnpm --filter mobile check:barcode`** round-trips the encoder through
  decoders written separately from it. Worth keeping: the first version of that
  check shared a copy-pasted Code 128 table with the implementation and passed
  2,500 round-trips while the table had two bogus rows shifting every code value
  above 82.

Deliberately not done: no cloud backup of cards (so they don't survive a new
phone — accepted), no brightness boost when a card is open, and no card
reordering.

## Original specs (for reference)

- **Pantry "add to list" leaves a checked item / weekly builder under-suggests.**
  Root cause: checking an item off a list marks it `checked` but never removes
  it, and that's also how it enters the pantry — so a bought item lingers on
  the list as a checked row. The pantry swipe-add's duplicate guard
  (`already = target.items.some(name matches)`) then matches that stale checked
  row and skips adding, so the user sees the previously-bought (ticked) item
  instead of a fresh "to buy" one. The weekly builder's `excludeKeys` has the
  same blind spot (excludes names on a list even when checked).
  **Fix (approved, not yet implemented):** when the item already exists on the
  target list, branch on its state — unchecked → leave it; **checked → un-check
  it** (revive to "to buy"); absent → add fresh. Apply the same revive logic to
  the vibe-check deck's add-to-list, and make the weekly builder ignore checked
  items. User will give the heads-up to implement.
- **Align pantry/vibe-check left-swipe label** — make both say **"Add to list"**
  (vibe-check currently says "Almost out"). Approved, not yet implemented.
- **Unify add-to-list destination (Option A, AMENDED — per-item home list).**
  Single-item swipe-adds from the Pantry tab and the Vibe Check deck route to
  the item's remembered **home list** (the list it was added to). No chip.
  - Persist a per-item `name → homeListId` map on-device: `lib/item-home-list.ts`
    mirroring the item-memory/store-prefs pattern (AsyncStorage + in-memory +
    hydrate at startup). `rememberItemList(name, listId)` is called whenever an
    item is added to a list (both providers, all add paths); last-add wins.
  - On swipe-add: `homeListId = recallItemList(name)`.
    - Home list still live → add there silently (revive if it's on that list
      checked; no-op if already there unchecked; else add fresh), then a **soft
      auto-dismissing toast**: "‹item› added to ‹list›".
    - Home list missing/deleted, or none recorded, or id-space mismatch
      (local↔household) → open the ListPickerSheet (already has "New list…").
      The chosen/created list becomes the item's new homeListId, then add + toast.
  - Needs a lightweight Toast component (new — fade in/out, ~2s, queue-safe).
  - Scope: SINGLE-item adds only. The #2 weekly builder keeps its one-destination
    picker (a generated weekly shop belongs on one list, not scattered per item).
  - Home = the list it was LAST added to (confirmed by user): `rememberItemList`
    overwrites on every add, so re-homing is automatic.
  Not yet implemented.

## Phase overview

| Wave | Features | Native dep? | Backend? | Risk |
|---|---|---|---|---|
| **1 — JS-only, high value ✅** | #3 Per-item memory · #1 Pantry swipe rows · #4a Store price intelligence | No | No | Low |
| **2 — orchestration ✅** | #2 Build my weekly list · #6 Shopping Mode | No | No | Low–Med |
| **3 — infra/backend** | #4b Price history · #7a Recurring staples (in-app) · #5 Live household shopping | No new native (Supabase realtime) | Migrations + RLS | Med–High |
| **4 — push** | #7b Auto-restock reminders | Yes (`expo-notifications`) | Scheduling | High (needs dev build + permissions) |

Dependency notes: **#2 depends on #3** (uses learned usuals for prefill). #4b's
purchase-price log is also what makes #7 accurate — build the log once, share it.
Wave 1 & 2 add **no native modules**, so they don't complicate the build and stay
easy to verify. Native/push is deliberately last.

---

## Wave 1 — JS-only, ship fast

### #3 · Per-item "usual" memory  *(do first — #2 depends on it)*
- **Goal:** when you re-add an item, prefill its usual quantity, unit, and store.
- **Extends:** the exact on-device cache pattern in `lib/categorize` — add a
  parallel `lib/item-memory` (normalized name → {quantity, unit, store}),
  hydrated at startup like the category cache.
- **Writes:** update the memory whenever an item is saved with those fields
  (in the item sheet / `updateItem` path).
- **Reads:** `addItem` / the "Added to…" sheet seeds fields from memory.
- **Connection:** reinforces the same learning spine as categorisation; no new
  server data (stays a local learning cache, matching the categoriser precedent).
- **Files:** `lib/item-memory.ts` (new), `app/_layout.tsx` (hydrate),
  `components/item-sheet.tsx`, `app/list/[id].tsx` (`doAdd`).
- **Native/backend:** none. **Risk:** low.

### #1 · Pantry tab swipe rows (snooze / still-good)
- **Goal:** on the Pantry tab, swipe a row to **"Still good"** (snooze the
  prediction — the model learns to wait longer) and to **"Running low"** (adds it
  to a list). No hard delete.
- **Extends:** reuse `SwipeableItemRow` (from `app/list/[id].tsx`) and the
  **already-existing** `markStillGood` / `markAlmostOut` from `pantry-intel`.
- **Connection:** the Pantry tab and the home vibe card now drive the same
  learning actions — one behaviour, two surfaces.
- **Files:** `app/(tabs)/pantry.tsx`, possibly extract `SwipeableItemRow` into a
  shared `components/`.
- **Note:** "Running low → add to list" needs a target list picker (shared with #2).
- **Native/backend:** none. **Risk:** low.

### #4a · Insights: per-store price intelligence
- **Goal:** "You usually pay less for milk at Aldi" — cheapest-store hints and
  spend-per-store, from data already on items (`priceCents` + `store`).
- **Extends:** `insights.tsx` — add store/price aggregations alongside the
  existing spend-by-category.
- **Connection:** pure payoff on the price + store fields already captured; no
  new data model.
- **Files:** `app/(tabs)/insights.tsx`, maybe `lib/price-intel.ts` (new, pure).
- **Native/backend:** none. **Risk:** low.
- **Limitation:** only reflects items currently on lists until #4b adds history.

---

## Wave 2 — orchestration (no new deps)

### #2 · "Build my weekly list" (flagship)
- **Goal:** one tap generates a ready-to-shop list from predicted-low pantry
  items + usual staples, each pre-categorised with its usual quantity and store.
- **Orchestrates existing pieces:** `pantry-intel` stats/predictions +
  `lib/categorize` + `lib/store-prefs` + **#3 item-memory** + `groceries.addList`
  / `addItem`.
- **Connection:** the clearest expression of the whole spine — the pantry's
  learning becomes a finished list. No new data, just composition.
- **UX:** a preview/confirm sheet (tick which suggestions to include) before the
  list is created — reuse the quick-add review pattern.
- **Files:** `lib/weekly-list.ts` (new, pure selection logic), a builder sheet
  component, entry point on the Lists screen.
- **Native/backend:** none. **Risk:** low–med (logic + a new screen).

### #6 · Shopping Mode
- **Goal:** a focused in-store view of a list — big tap targets, category/aisle
  grouping (reuse the categoriser order), progress, keep-awake.
- **Extends:** a new presentation of an existing list; no data change.
- **Files:** `app/list/[id]/shop.tsx` (or a mode toggle on the list screen),
  `expo-keep-awake` (already an Expo-managed module, no custom native).
- **Native/backend:** none. **Risk:** low–med.

---

## Wave 3 — ✅ all three shipped (not yet device-verified)

Migration numbers shifted by one from the specs below: 0012 was taken by
multi-household, so the purchase log is **0013**, cadence **0014**, claims
**0015**.

### #4b · Spending over time

`price_entries` already existed from 0001 with the right shape and a working RLS
policy — it had simply never been written to. 0013 adds a normalized `item_key`,
quantity/unit, and the two indexes the screen queries; a parallel table would
have meant two sources of truth for one fact. Deliberately **not** published to
realtime: nothing watches it live, and publishing would push a socket message to
every member on every check-off.

Both check-off paths write it (Shopping Mode was silently logging null prices
before), and the detail is snapshotted at check-off rather than when the debounce
fires, so editing a row in between can't rewrite what the log says was paid.

`lib/purchase-log.ts` is where the care went, all of it about not asserting
things that aren't true: local Monday week boundaries (UTC pushes a Sunday
evening shop into next week east of Greenwich), empty weeks emitted rather than
skipped, averages over *active* weeks, week-over-week across the two most recent
*complete* weeks, and median baselines compared per-unit within a matching unit
bucket. `check:purchase-log` pins all of it and passes under five timezones.

The chart uses one fill for every bar — bar length already encodes the amount, so
shading by value would double-encode it — and labels the partial current week
rather than recolouring it, because it's incomplete data, not less spend.

### #7a · Recurring staples

The whole mechanism is `effectiveInterval`'s precedence chain: user cadence →
learned rate → category default. Because the due date, the deck, the pantry bar
and the weekly builder all read the interval through that one function, a pinned
cadence reaches all of them without any of them knowing the feature exists. The
builder needed no change at all.

`keep_stocked` stays a separate column from `cadence_days` because they're
independent claims — a fixed cadence on a non-staple is reasonable, and so is
marking a staple while still letting Korb learn. The flag doesn't move the due
date; it decides what wins a place in the **capped** deck.

`check:pantry-intel` caught `recordPurchase` rebuilding the stat from scratch and
wiping the user's staple settings on first re-purchase — the feature undoing
itself. It also pins that a null/zero cadence falls through rather than reading
as "due now", and that setting a cadence clears a stale snooze while merely
toggling the flag does not.

### #5 · Live household shopping

Claims live on the row (0015), presence lives on the socket — the split is the
design. A claim has to survive the claimer backgrounding the app or losing signal
in a shop basement, which anything socket-scoped cannot; "who's shopping right
now" *should* evaporate when someone closes the app, which is exactly what
socket-scoped membership gives for free.

No unique constraint and no `claims` table: a claim is a hint between people who
trust each other, not a lock. The failure it prevents is buying two of something,
and the cost of getting it wrong is a spare bottle of milk. Any member can
release any claim — if someone's phone died holding one, the household has to be
able to take the item back.

The UI appears **only** when a second person is online or an item is already
claimed, so a solo shopper's list looks exactly as it did before.

### Deliberately not done

- No push notification for a claim or a due staple — that's #7b, Wave 4.
- No per-item price history *screen*; `historyFor` exists and is unused by UI.
- No "due soon" section separate from the Vibe Check deck: the deck already is
  that surface, and a second one would compete with it.
- Presence shows *that* someone is shopping, not which list or aisle.

## Original Wave 3 specs (for reference)

### #4b · Insights: price history over time
- **Goal:** spend trends across weeks, not just current lists.
- **Needs:** a **purchase-price log** — persist price/store/date when an item is
  checked off (ties into the existing `logPurchase` moment in `pantry-intel`).
- **Schema:** new migration `0012_purchase_log` (household-scoped table + RLS),
  plus a local mirror for on-device lists.
- **Connection:** the same log powers #7's accuracy — build once, use twice.
- **Native/backend:** migration + RLS. **Risk:** med.

### #7a · Recurring staples (in-app surfacing)
- **Goal:** mark a pantry item "always keep" with a cadence; surface it as **due**
  in-app (vibe deck / a "due soon" section) when the interval elapses.
- **Schema:** add cadence fields to pantry stats — migration `0013_restock_cadence`
  (+ local parity in `pantry-intel`).
- **Connection:** burn-rate + cadence → the same list-building path as #2.
- **Native/backend:** migration. **Risk:** med. (In-app only; the *reminder* is #7b.)

### #5 · Live household shopping
- **Goal:** presence ("Sara is shopping now"), live check-offs (already realtime),
  and **item claiming** so two people don't buy the same thing.
- **Extends:** the household realtime channel already in `store/household`.
- **Schema:** `claimed_by` (+ optional `claimed_at`) on `list_items` — migration
  `0014_item_claim` + RLS so only household members can claim/unclaim; Supabase
  **Presence** for "who's shopping now" (no new native dep).
- **Connection:** deepens the household spine; claims live on the shared item, not
  a side channel.
- **Native/backend:** migration + RLS + realtime presence. **Risk:** med–high.
- **Note:** cloud-only by nature; must degrade gracefully for solo/local users.

---

## Wave 4 — push (native)

### #7b · Auto-restock reminders (push)
- **Goal:** notify you (and optionally the household) when a recurring staple is
  due, without opening the app.
- **Needs:** `expo-notifications` (native module → a fresh dev build + config
  plugin), notification permissions UX, and scheduling (local scheduled
  notifications for solo; a server/edge trigger for household-wide).
- **Connection:** the nudge targets the #7a cadence data and drops into the #2
  list-builder — no independent tracking.
- **Native/backend:** native module + permissions + scheduling. **Risk:** high.
- **Sequenced last** because it forces a native rebuild and store-permission
  review; keep it out of the earlier waves so they stay pure-JS and fast.

---

## Cross-cutting checklist (apply to every feature)

- [ ] Works for **both** local-only and cloud (household) lists.
- [ ] Any new item/pantry field added to the local store **and** a Supabase
      migration (`0012+`), with RLS if household-shared.
- [ ] No parallel data store — extends `groceries` / `pantry-intel` /
      `household` / `store-prefs` / `categorize`.
- [ ] Reuses existing interaction patterns (`SwipeableItemRow`, quick-add review
      sheet, the item sheet) rather than inventing new ones.
- [ ] The dead-end rule: no mode hides its own exit.
- [ ] typecheck + Android bundle + real-build verification before "done".
- [ ] Branch returns to a shippable state after each commit.

## Open decisions for later

1. Should per-item memory (#3) stay on-device (like the categoriser) or sync per
   household? Recommendation: on-device for now; revisit if households want
   shared "usuals."
2. "Build my weekly list" (#2): into a brand-new list each time, or append to a
   chosen existing one? Recommendation: offer both in the confirm sheet.
3. Household push (#7b): per-user reminders vs one household-wide nudge —
   affects whether scheduling is local or server-side.
