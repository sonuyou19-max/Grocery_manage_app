/**
 * korb.app: the home page in seven languages (site-home.mjs), and the pages the
 * stores ask for: policy, terms, help, and how to have an account deleted.
 * Plain files in /site, for any web host. Nothing is loaded from anywhere else.
 *
 * The policy and the terms are the app's own texts, so the page and the app
 * cannot say different things. `node scripts/check-legal.mjs --write` writes
 * them, and without --write it fails when they are out of date.
 */
import { home, LANGUAGES, WORDS } from './site-home.mjs';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The little of markdown that lib/legal uses. */
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/[\w.]+@[\w.]+\w/g, (m) => `<a href="mailto:${m}">${m}</a>`);

function html(markdown) {
  const out = [];
  let list = false;
  for (const block of markdown.trim().split(/\n+/)) {
    if (list && !block.startsWith('- ')) {
      out.push('</ul>');
      list = false;
    }
    if (block.startsWith('# ')) out.push(`<h1>${inline(block.slice(2))}</h1>`);
    else if (block.startsWith('## ')) out.push(`<h2 id="${slug(block.slice(3))}">${inline(block.slice(3))}</h2>`);
    else if (block.startsWith('- ')) {
      if (!list) out.push('<ul>');
      list = true;
      out.push(`<li>${inline(block.slice(2))}</li>`);
    } else out.push(`<p>${inline(block)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}

const PAGES = ['support', 'delete-account', 'privacy', 'terms'];
const URL = 'https://korb.app/';

/**
 * Cloudflare hides every email address it finds behind a script, which site/_headers
 * refuses to run: `email_off` keeps support@korb.app readable.
 *
 * `at` is the page's own address under korb.app, `language` that of its words.
 */
const page = (at, title, about, body, language = 'en') => {
  const say = WORDS[language];
  const isHome = at === '' || at in LANGUAGES;
  const up = at ? '../' : '';
  // The home page has the way to delete an account further down, next to what is kept.
  const links = PAGES.filter((path) => !isHome || path !== 'delete-account').map((path) =>
    path === at ? `<span aria-current="page">${say[path]}</span>` : `<a href="${up}${path}/">${say[path]}</a>`,
  );
  const homeOf = (l) => (l === 'en' ? '' : `${l}/`);
  const languages = Object.entries(LANGUAGES).map(([l, name]) =>
    l === language
      ? `<span aria-current="page" aria-label="${name}">${l.toUpperCase()}</span>`
      : `<a href="${up}${homeOf(l) || (up ? '' : './')}" lang="${l}" hreflang="${l}" aria-label="${name}">${l.toUpperCase()}</a>`,
  );
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${about}">
<link rel="canonical" href="${URL}${at ? `${at}/` : ''}">
${isHome ? `${Object.keys(LANGUAGES).map((l) => `<link rel="alternate" hreflang="${l}" href="${URL}${homeOf(l)}">`).join('\n')}\n<link rel="alternate" hreflang="x-default" href="${URL}">\n` : ''}<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${URL}share.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}icon.png">
<link rel="stylesheet" href="${up}style.css">${isHome ? `\n<script src="${up}basket.js" defer></script>` : ''}
</head>
<body>
<!--email_off-->
<header>
<a class="mark" href="${isHome ? './' : up}"><img src="${up}mark.png" alt="" width="44" height="44">Korb</a>
<nav aria-label="${say.pages}">${links.join('\n')}</nav>
</header>
<main${isHome ? ' class="home"' : ''}>
${isHome ? `<nav class="languages" aria-label="${say.languages}">${languages.join('\n')}</nav>\n` : ''}${body}
</main>
<footer${isHome ? ' class="home"' : ''}>
<p>Korb, Sonu Kumar Suman, ${say.belgium}. <a href="mailto:support@korb.app">support@korb.app</a></p>${isHome && say.english ? `\n<p>${say.english}</p>` : ''}
</footer>
<!--/email_off-->
</body>
</html>
`;
};

const LOST = `
# This page is not here

The address may be old or mistyped.
`;

const SUPPORT = `
# Help with Korb

Write to **support@korb.app**. Say which phone you use and what you saw on the screen. A picture of the screen helps. Please leave out receipts and anything else you would rather keep to yourself.

## The sign-in code does not arrive

Look in your spam folder, and check the address you typed. A new code replaces the one before it, so use the latest. If nothing comes after a few minutes, write to us from the address you are trying to sign in with.

## Sharing lists with someone

Open Settings and tap your household. There is a code there to send. The other person installs Korb, signs in, chooses to join a household and enters the code. You then say yes to their request.

## A receipt was read wrongly

Tap a line to correct it before you save. Flat, in good light and with the whole receipt in the picture works best. A long receipt can be photographed in several parts.

## Korb asks about an AI

Reading receipts and recipes, sorting unknown items and the weekly text use an AI made by another company, Anthropic. Korb asks before it sends anything. Lists, sharing, the pantry and store cards work without it. You can change your answer in Settings, under AI help.

## Changing phones

Sign in on the new phone with the same email address, and your household is there. Store cards are kept only on the phone they were added on, so add those again.

## Taking your data with you

Settings, then Download my data, gives you a file with everything Korb holds about you.
`;

const DELETE = `
# Delete your Korb account

This page is for the app **Korb: Shared Grocery Lists**, made by Sonu Kumar Suman.

## In the app

- Open Korb and go to **Settings**.
- Scroll to the end and tap **Delete account**.
- Read what will be deleted and confirm. It happens at once and cannot be undone.

## Without the app

Write to **support@korb.app** from the email address of your account, and ask for it to be deleted. We may write back to that address to make sure it was you. We delete the account within 30 days.

## What is deleted

- Your account, your email address and the name you chose.
- Your part in every household. A household you are alone in goes too, with its lists, pantry, prices and receipts.
- Store cards, which are only on your phone.

## What stays

- Lists in a household that others are still in. They stay with them, without your name.
- Backups, until our hosting provider overwrites them on its schedule.
- Counts of how often AI features were used, for about a week. They stop abuse.
- Words you had sorted, in a word list that does not say who used them.

## Deleting only some of it

You can keep the account and delete a list, a receipt or an item in the app. To have something else removed, write to **support@korb.app**.
`;

export function site(privacy, terms) {
  const homes = Object.keys(LANGUAGES).map((l) => {
    const { title, about, body } = home(l);
    const at = l === 'en' ? '' : l;
    return [at ? `${at}/index.html` : 'index.html', page(at, title, about, body, l)];
  });
  return {
    ...Object.fromEntries(homes),
    'support/index.html': page('support', 'Help with Korb', 'Answers and a way to reach us.', html(SUPPORT)),
    'delete-account/index.html': page('delete-account', 'Delete your Korb account', 'How to delete your Korb account, and what is deleted.', html(DELETE)),
    'privacy/index.html': page('privacy', 'Korb privacy policy', 'What Korb does with your data.', html(privacy)),
    'terms/index.html': page('terms', 'Korb terms of service', 'The terms for using Korb.', html(terms)),
    // Shown at whatever address was wrong, so its links start at the root.
    '404.html': page('404', 'Page not found', 'This page is not here.', `${html(LOST)}\n<p><a href="../">Korb</a></p>`)
      .replace(/(href|src)="\.\.\//g, '$1="/')
      .replace(/<link rel="canonical".*\n/, '<meta name="robots" content="noindex">\n'),
  };
}
