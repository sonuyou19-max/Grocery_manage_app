# Answers for the store forms

Written on 25 December 2026 from what the app does. The stores hold you to these
answers, so change them here when the app changes. The privacy policy says the
same things in words.

## Both stores

| | |
|---|---|
| Name, texts | `texts/`, one file per language |
| Category | Food & Drink (Apple: second category Productivity) |
| Privacy policy | https://korb.app/privacy/ |
| Help | https://korb.app/support/ |
| Deleting an account | https://korb.app/delete-account/ |
| Contact | support@korb.app |
| Ads | None |
| Things to buy | None in the first version |
| Reviewer sign-in | `REVIEW.md` |

The web pages are in `/site`. They are online at
korb-app.netlify.app, and have to open at korb.app before you fill in the forms.

## Apple: App Privacy

Tracking: **No**. For every line below: linked to the user **Yes**, used for
tracking **No**, purpose **App Functionality**.

| Tick | Because |
|---|---|
| Contact Info → Email Address | sign-in |
| Contact Info → Name | the name shown to the household |
| User Content → Photos or Videos | receipt photos are sent to be read. Korb does not keep them; the AI company may hold a request for a while |
| User Content → Other User Content | lists, items, pantry, recipes and sentences typed in |
| Purchases → Purchase History | receipts and prices |
| Identifiers → User ID | the account |
| Identifiers → Device ID | the address notifications are sent to |
| Usage Data → Other Usage Data | how often AI is used in a day, against abuse |
| Diagnostics → Crash Data | crash reports. Here answer linked: **No** |

Do not tick: location, contacts, health, payment info, browsing, search history,
advertising data. Store card numbers never leave the phone, so they are not
collected.

## Google: Data safety

- Does your app collect or share data: **Yes**
- Encrypted in transit: **Yes**
- Ways to create an account: **Username and other authentication** (a code by email)
- Delete account URL: https://korb.app/delete-account/
- Can people ask for some data to be deleted without deleting the account: **Yes**, same page

Collected, and **not shared**. Supabase, Anthropic, Resend, Expo and Sentry work
on our behalf, which Google does not count as sharing. Processed ephemerally:
**No** for all.

| Data type | Required or optional | Purpose |
|---|---|---|
| Personal info → Name | Optional | App functionality |
| Personal info → Email address | Optional | Account management |
| Personal info → User IDs | Optional | App functionality, Account management |
| Financial info → Purchase history | Optional | App functionality |
| Photos and videos → Photos | Optional | App functionality |
| Files and docs → Files and docs | Optional (a receipt as PDF) | App functionality |
| App activity → Other user-generated content | Optional | App functionality |
| App activity → Other actions | Optional (how often AI is used) | Fraud prevention, security |
| App info and performance → Crash logs | Required | Analytics |
| App info and performance → Diagnostics | Required | Analytics |
| Device or other IDs | Optional (for notifications) | App functionality |

## Google: the other declarations under App content

- **App access**: restricted, see `REVIEW.md`
- **Ads**: no
- **Target audience**: 16–17 and 18 and over. Nothing younger: the terms say 16.
- **Health apps**: no health features. The climate score is about food, not health.
- **Financial features**: none
- **Government app**: no
- **Advertising ID**: not used
- **News app**: no
- **AI label for store pictures**: the banner and the icon are drawn, leave it
  empty. The screenshots are real, but the small product pictures in them were
  made by an AI. Read Google's note next to the box; ticking it does no harm.

## Age

Apple: answer the questions, then choose **Override to Higher Age Rating → 16+**.
Apple requires that when your own terms ask for a minimum age, and Korb's say 16.

- In-app controls: none
- Web access without limits, user content for a wide public, messaging, sharing
  a location, advertising: no. Lists are seen only by people invited to them.
- Alcohol, tobacco or drug references: **infrequent**. Somebody can write beer or
  wine on a list, and Korb shows a picture of it.
- Everything else: none

Google asks similar questions (IARC). Give the same answers. Under 16 is kept out
by the target audience above.

## Apple: the rest

- **EU trader status**: your decision, with whoever does your taxes. If you say
  trader, Apple shows your address or P.O. box, phone number and email on the
  store page in the EU. Apple does not list the app in the EU without an answer.
- **Export compliance**: already answered in `app.json`.
- **Content rights**: no third-party content. Shops are named, without their logos.
- **Price**: free.
- **Copyright**: 2026 Sonu Kumar Suman
