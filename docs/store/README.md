# Korb in the app stores

| What | Where |
|---|---|
| Texts in seven languages, to copy field by field | `texts/` |
| Answers for the forms | `FORMS.md` |
| The reviewers' account and the notes for them | `REVIEW.md` |
| Google's banner and icon | `pictures/`, drawn by `node apps/mobile/scripts/store-banner.mjs` |
| Screenshots in seven languages | `cd apps/mobile && node tester/store.mjs`, about two minutes, then `tester/out/store/<language>/` |
| Web pages | `/site`, written by `node apps/mobile/scripts/check-legal.mjs --write`; the screens on the home page by `node tester/store.mjs` in `apps/mobile` |

`apps/mobile/scripts/check-store-texts.mjs` checks the length of every field and
that no text names the other store or sells something that is not for sale.

The screenshots are the real app with an invented household. Seven per language,
in the order the stores should show them:

| Folder | Goes to |
|---|---|
| `iphone-large`, 1320 × 2868 | App Store Connect, 6.9-inch iPhone |
| `iphone-medium`, 1179 × 2556 | App Store Connect, 6.1-inch iPhone |
| `google-phone`, 1080 × 1920 | Play Console, phone screenshots |

Apple takes its icon from the app itself. Take the pictures again when a screen in
them changes: both stores want pictures of the app as it is.

The translations were written by an AI. Have somebody who grew up with the
language read each one before it goes out.

## After the first release

- Put the store links into `APP_DOWNLOAD_URL` in `apps/mobile/src/lib/invite.ts`,
  so an invitation says where to get Korb.
- Put `https://korb.app/privacy/` and `https://korb.app/terms/` into
  `apps/mobile/src/lib/legal.ts`, once the pages are online.
- On korb.app, replace "Coming to the App Store and Google Play" with links to
  the two stores (`soon` in `apps/mobile/scripts/site-home.mjs`).
- When Korb Plus goes on sale: the texts, the Purchases answers and the notes for
  the reviewers have to say so first.
