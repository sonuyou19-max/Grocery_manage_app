/**
 * Legal copy shown in-app (Settings → Legal) so the Privacy Policy and Terms
 * are always reachable — a requirement for App Store / Play review.
 *
 * The copies in `/legal/*.md` and the web pages in `/site` are WRITTEN FROM the
 * texts below: change them here, then run `node scripts/check-legal.mjs --write`.
 * Kept by hand, the copies had drifted apart. Operator: Sonu Kumar Suman (individual, Belgium); contact
 * support@korb.app. Still needs a professional review before publishing.
 *
 * Once the documents are hosted on a website, set PRIVACY_URL / TERMS_URL and
 * the Settings rows will open those instead of the bundled screen. The store
 * listing's "Privacy Policy URL" field needs a hosted URL regardless.
 */

export const PRIVACY_LAST_UPDATED = '26 December 2026';
export const TERMS_LAST_UPDATED = '25 December 2026';

/** Hosted URLs — leave empty to use the bundled in-app screens. */
export const PRIVACY_URL = '';
export const TERMS_URL = '';

export type LegalDoc = 'privacy' | 'terms';

export const PRIVACY_MD = `# Privacy Policy

Last updated: ${PRIVACY_LAST_UPDATED}

This Privacy Policy explains how **Sonu Kumar Suman** ("we", "us") handles your personal data when you use the Korb app. We are the data controller. For any privacy question, contact us at **support@korb.app**.

## Who this applies to

Korb is intended for users aged 16 and over. It is not directed at children, and we do not knowingly collect data from anyone under 16.

## If you use Korb without an account

Your lists, your pantry, your recipes and everything you type stay on your phone, and we do not receive them. The one exception is something you start yourself: if you use quick add, scan a receipt, import a recipe or ask for a lighter alternative, what you typed, photographed or tapped is sent to be read, as described under "AI features" below.

## If you have an account

- **Account data** — your email address, used to send you a sign-in code, and the display name you choose.
- **Household data** — the household name and invite code, which accounts are members, and requests to join.
- **Grocery and pantry data** — the lists and items you create, with amounts, prices, shops and who added or claimed an item; which items you check off; and what we work out from that, such as how often you buy something.
- **Recipes** — the ones you import: name, link, servings, cooking time, ingredients and steps, and which of your lists was made from one.
- **Receipts** — if you scan one, its shop, date, lines, prices, discounts and totals are saved for your household.
- **Notifications** — if you allow them, an address for your phone that lets us tell you when somebody asks to join your household or answers your request.
- **Subscription status** — if you subscribe to Korb Plus, the date your access runs until, which store sold it, and that purchase's identifier.

Everything in a household can be seen and changed by all of its members.

## Technical data

- A session token that keeps you signed in. Signing out removes it, and your household's lists, from the phone.
- A daily count of how often AI features were used, per account, or per internet address (IP address) if you are not signed in. It stops abuse and runaway costs.
- Crash reports. They describe the fault, the phone model and the screen you were on, never the contents of your lists, recipes or receipts.
- Short-lived server logs at our hosting provider, which include internet addresses.

## The website, and writing to us

The pages at korb.app set no cookies, count no visitors and load nothing from other companies. The company that hosts them keeps short-lived server logs, which include internet addresses.

If you write to support@korb.app, we use your email address and what you wrote to answer you, and delete both when they are no longer needed for that.

## What we never collect

We do not collect your contacts, precise location, advertising identifiers or payment card details, and we do not sell your data or use it for advertising.

## AI features

Some features send text or pictures to our server, and from there to Anthropic, to be read by an AI model. Korb asks you before the first time, and sends nothing to an AI unless you say yes. You can change your answer at any time in Settings → AI help; everything that does not need AI keeps working. The features are:

- **Sorting an item** — when you are signed in and add a word the app does not know, that word.
- **Quick add** — the sentence you typed.
- **Scanning a receipt** — the photos or the PDF you choose. The pictures are read and not kept. What was read is held for up to a day so that a lost connection does not cost you the scan. A receipt can show more than groceries, so photograph only what you want read.
- **Importing a recipe** — our server fetches the page you linked, or reads the text you pasted, and takes the recipe's name, its serving count, its cooking time and its ingredients. If the page has cooking steps, they are sent once more, to be written down in short. For a video link it reads the description its creator wrote. We do not keep the page. What was read is held for up to a day, so that you can put the app away or close it meanwhile and still get your recipe. The recipe itself is saved for you, as listed above, with the steps in short, or in the words you pasted.
- **Lighter alternatives** — the name of the item you tapped.
- **Weekly recap** — a short summary of your household's week, such as totals and item names.

Anthropic does not use this data to train its models. Words the AI has sorted are kept in a shared word list so the same word is not looked up twice. The list does not say who used a word, and a word is shown to others only after several different people have used it.

## The camera, and your store cards

If you add supermarket loyalty cards, the card number and its shop are stored **only on your phone**. They are never sent to us or to anyone else, and are not shared with your household. Cards are kept separately for each signed-in account on the phone. They stay on the phone when you sign out, hidden until the same account signs in again. Deleting a card, or deleting your account, removes them.

For a store card, the camera or the picture you choose is used only to read the barcode, on the phone; no photo is stored or uploaded. For a receipt, the photo is uploaded to be read, as described above.

## Why we use your data, and the legal basis

- To provide the service you signed up for: storing and syncing your lists, households, receipts and the notifications you allowed (GDPR Art. 6(1)(b), contract).
- To run the AI features, only if you said yes to them (GDPR Art. 6(1)(a), consent).
- To keep the service secure and working: preventing abuse, controlling costs, fixing crashes and answering what you write to us (GDPR Art. 6(1)(f), legitimate interest).

## Who processes it for us

- **Supabase** — hosting, database and sign-in. Your data is stored in the EU (Frankfurt).
- **Anthropic** — reads what the AI features send, as listed above.
- **Resend** — delivers the email with your sign-in code. It sees your email address.
- **Cloudflare** — hosts the pages at korb.app, and sees the internet address of whoever opens them. It also passes on what you write to support@korb.app.
- **Google** — keeps our mailbox (Gmail), where what you write to support@korb.app arrives.
- **Expo**, and **the maker of your phone's system** (Apple or Google) — deliver notifications to your phone, if you allow them. A notification contains the household's name and the display name of the person asking.
- **Sentry** — receives crash reports, stored in the EU (Germany).
- **The app store you got Korb from**, and **RevenueCat** — handle payment if you buy Korb Plus and tell us until when it is active. They receive no grocery, pantry, recipe or household data, and we never see your payment details.

We may also disclose data if the law requires it.

Some of these companies process data outside the EU/EEA, for example in the United States. Where they do, we rely on appropriate safeguards such as Standard Contractual Clauses.

## How long we keep it

- Your account and household data: for as long as your account exists.
- Purchases: one year. Older ones are deleted automatically.
- Recipes: until somebody in your household deletes them, or your household is deleted.
- Receipts: until your household is deleted, or until you ask us to remove them.
- What was read from a receipt or for a recipe but not yet saved: up to a day or two.
- Counts of AI use, including internet addresses: about a week.

When you delete your account in Settings, we remove it and the data tied to it. If you are the last member of a household, that household goes too, with its lists, pantry, recipes and receipts. If others are still in it, the lists and recipes stay with them, without your name. Backups are overwritten on our provider's schedule.

Ending a Korb Plus subscription does **not** delete anything: older history stops being shown beyond the free window, and is shown again if you subscribe again.

## Your rights

If you are in the EU/EEA or UK, you have the right to access, correct, delete, export, restrict, or object to the processing of your data, and to withdraw consent, for example by switching off AI help in Korb's settings or notifications in your phone's settings. You can download your data in Settings → Download my data and delete everything in Settings → Delete account, or email **support@korb.app** to exercise any other right. You may also complain to your local data protection authority.

## Security

Data is encrypted in transit, and access to household data is enforced at the database level so only members can read or change it. Your login is kept in your phone's protected storage. No system is perfectly secure, but we take reasonable measures to protect your information.

## Changes

We may update this policy. Important changes will be reflected by the "Last updated" date above and, where appropriate, pointed out in the app.

## Language

This policy is written in English, and the English version is the binding one. Where we offer a translation, it is provided for convenience; if it differs from the English text, the English text applies — except where the law of your country of residence requires otherwise.

## Contact

**Sonu Kumar Suman** (operating Korb as an individual, based in Belgium) — **support@korb.app**`;

export const TERMS_MD = `# Terms of Service

Last updated: ${TERMS_LAST_UPDATED}

These Terms govern your use of the Korb app provided by **Sonu Kumar Suman** ("we", "us"), operating Korb as an individual based in Belgium. By using Korb you agree to these Terms. If you do not agree, please don't use the app.

## Eligibility

You must be at least 16 years old to use Korb.

## Your account

You can use Korb without an account. If you create one, you're responsible for keeping access to your email secure, since sign-in uses a one-time code sent to it. You're responsible for activity that happens under your account.

## Households and shared content

Anything you add to a shared household can be seen and changed by other members. Only invite people you trust, and share invite codes carefully.

## Acceptable use

Please don't use Korb for anything unlawful, attempt to break or gain unauthorised access to the app or its backend, or abuse the AI or other features with automated or excessive requests. We may suspend access that violates these Terms.

## Korb Plus (subscription)

Korb is free to use. Everything you need to run a household costs nothing: your lists, cloud backup and live sync, sharing a household with other people, your loyalty cards, the pantry's restock predictions, and your recent spending.

**Korb Plus** is an optional paid subscription. It is not on sale in every app store yet. Until it is on sale in yours, everything below is free. It adds:

- a full year of spending history, instead of only the most recent weeks;
- price-change tracking, and cheaper-elsewhere comparisons between shops;
- your written weekly recap;
- the pantry-mix and staples breakdowns, the weekly list built from your pantry, and your itemised purchase history;
- your climate score week by week;
- importing a recipe from a link or pasted text, checked against your pantry;
- no limit on the number of households you create.

Which features sit on which side may change as the app develops; if we move something you already rely on out of the free tier, we will tell you before it takes effect.

**Free to start.** Every new account gets Korb Plus free for at least 30 days from the day it is created. You do not need to enter payment details to get it, and it does not turn into a paid subscription on its own — nothing is charged unless you choose to subscribe.

**Prices and billing.** Plus is offered monthly or annually. The exact price for your country, including VAT, is shown in the app before you confirm, and again by the app store at the moment of purchase. Payment is taken by the app store you downloaded Korb from, not by us.

**Renewal.** Subscriptions renew automatically at the end of each period until cancelled. The app store charges the renewal within 24 hours before the current period ends.

**Cancelling.** Cancel any time in your app store account, under subscriptions. Cancelling stops the next renewal; you keep Plus until the end of the period you have already paid for. We cannot cancel it on your behalf.

**Refunds.** Refunds are handled by the app store under its policy. If you believe something has gone wrong, contact us and we will help where we can.

**Right of withdrawal (EU/EEA).** As a consumer you normally have 14 days to withdraw from a distance contract. Because Plus gives you immediate access to digital content, you are asked to agree at purchase that the service starts straight away, and you acknowledge that you lose the right of withdrawal once it has been fully performed. This does not affect your other statutory rights.

**If your subscription ends.** Nothing is deleted. Your older shopping history stays exactly where it is — it simply stops being shown beyond the free window, and the Plus features above stop being shown. Everything reappears in full if you subscribe again. You keep full use of every free feature, including sharing your household and your loyalty cards, and any household you already created stays yours.

**Price changes.** If we change the price of an existing subscription, you will be told in advance and asked to accept before it applies to you.

## AI features

If you allow it, Korb uses AI to sort items, understand quick-add text, read receipts and recipes, suggest lighter alternatives, and write your weekly recap. These are helpful suggestions, not guarantees — they can be incomplete or wrong. Always use your own judgement; don't rely on Korb for anything safety-critical, such as allergies.

## Your content

You keep ownership of the content you create. You grant us the limited permission needed to store, sync, and display it to you and your household, and to process it through our providers to deliver the features you use, as described in our Privacy Policy.

## Availability

We provide Korb "as is" and can't guarantee it will always be uninterrupted or error-free. We may change, suspend, or discontinue features.

## Limitation of liability

To the maximum extent permitted by law, we are not liable for indirect or consequential damages, or for lost data or missed purchases arising from your use of the app. Nothing here limits liability that cannot be limited under applicable law, including your statutory consumer rights.

## Termination

You can stop using Korb at any time and delete your account in Settings. We may end your access if you materially breach these Terms.

## Changes

We may update these Terms; continued use after changes means you accept them.

## Governing law

These Terms are governed by the laws of **Belgium**, subject to any mandatory consumer protections of your country of residence.

## Language

These Terms are written in English, and the English version is the binding one. Where we offer a translation, it is provided for convenience; if it differs from the English text, the English text applies — except where the law of your country of residence requires otherwise.

## Contact

**Sonu Kumar Suman** — **support@korb.app**`;

/**
 * Translated versions of the documents above, keyed by language code.
 *
 * Deliberately empty: these are binding legal texts, and the English source is
 * itself still awaiting a professional review. Translating first would mean
 * redoing every language once counsel edits the English. So the app serves the
 * English text in every language for now — which the "Language" clause in both
 * documents accounts for — and translations can be added here as they are
 * professionally prepared, one language at a time.
 *
 * To add one: `nl: { privacy: '# Privacybeleid …', terms: '# …' }`.
 */
const LEGAL_TRANSLATIONS: Partial<Record<string, Partial<Record<LegalDoc, string>>>> = {};

/**
 * The legal document to display, in the reader's language where a reviewed
 * translation exists and in English otherwise.
 */
export function legalDoc(doc: LegalDoc, language: string): string {
  const english = doc === 'terms' ? TERMS_MD : PRIVACY_MD;
  return LEGAL_TRANSLATIONS[language]?.[doc] ?? english;
}

/** Whether the reader is being shown English because their language has no translation. */
export const isLegalFallback = (doc: LegalDoc, language: string): boolean =>
  language !== 'en' && LEGAL_TRANSLATIONS[language]?.[doc] === undefined;
