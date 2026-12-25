# The tester

Invented people use the real app on a pretend phone. They tap, type, lose the signal and share a list, and everything is written down with pictures and films.

```
pnpm tester                    every story, two to three minutes
pnpm tester couple recipe      only these
pnpm tester:live start alex    a phone you steer yourself, one step at a time
node tester/store.mjs          the pictures for the app stores, in seven languages
```

The report is `tester/out/report/index.html`. Nothing in `tester/out` is committed.

In Claude Code, ask for the **korb-tester** agent ("let korb-tester try the pantry"). It runs the stories, then uses the live phone on its own and reports what it noticed.

It needs Playwright with a browser, and ffmpeg for the films. Cloud sessions have both. On a computer: `npm i -g playwright && npx playwright install chromium`.

| File | What it is |
| --- | --- |
| `stories/` | One file per person. Each checks one promise from the store text. |
| `phone.mjs` | The phone: sees only what is on the screen, taps where a finger would land. |
| `server.mjs`, `columns.mjs` | The pretend server: remembers, enforces who may see what, tells other phones about changes. |
| `ai.mjs` | Fixed answers in place of the seven AI helpers. |
| `homes.mjs` | Alex's household, for stories that do not start on day one. |
| `live.mjs` | Steering a phone by hand. |
| `store.mjs`, `store-words.mjs` | The store pictures, and what they say and show in each language. |
| `run.mjs`, `report.mjs` | Runs the stories side by side and writes the report. |

## What it cannot tell you

- **How it feels on an iPhone.** It is a browser: no camera, notifications, vibration, share sheet or real finger.
- **How good the AI is.** The answers here are fixed. `pnpm check:recipe-set` and the receipt tests are for that.
- **Whether paying for Plus works.** That needs an installed app and a store account.

## Keeping it honest

When a table gets a new column, add it to `columns.mjs`: the pretend server refuses columns it does not know, as the real one does. When a story fails, look at the film before blaming the app. A story can be wrong too.
