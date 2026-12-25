/**
 * The home page of korb.app, in every language of the app.
 *
 * What Korb does is said in the words of the store texts (docs/store/texts),
 * the headlines are those of the store pictures, and "4 to buy" is the app's
 * own. So there is one place to change each of them, and check-legal fails
 * until the page has followed.
 *
 * A basket holds each thing, as in the app. The big one can be filled: ticking
 * a grocery is a real checkbox and the drop is CSS, so only the count needs the
 * script (site/basket.js).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CAPTIONS, THINGS } from '../tester/store-words.mjs';
import { appWords } from './app-words.mjs';

const TEXTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs', 'store', 'texts');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const LANGUAGES = { en: 'English', de: 'Deutsch', fr: 'Français', it: 'Italiano', es: 'Español', nl: 'Nederlands', pl: 'Polski' };

/** What only the web page says. */
export const WORDS = {
  en: { belgium: 'Belgium', soon: 'Coming to the App Store and Google Play', fill: 'Tap to fill the basket', also: 'And also', private: 'Private from the start', support: 'Help', 'delete-account': 'Delete your account', privacy: 'Privacy', terms: 'Terms', languages: 'Languages', pages: 'Pages', english: '' },
  de: { belgium: 'Belgien', soon: 'Bald im App Store und bei Google Play', fill: 'Tippe an, was in den Korb soll', also: 'Und außerdem', private: 'Von Anfang an privat', support: 'Hilfe', 'delete-account': 'Konto löschen', privacy: 'Datenschutz', terms: 'Bedingungen', languages: 'Sprachen', pages: 'Seiten', english: 'Hilfe, Datenschutz und Bedingungen gibt es auf Englisch.' },
  fr: { belgium: 'Belgique', soon: 'Bientôt sur l’App Store et Google Play', fill: 'Touche un article pour remplir le panier', also: 'Et aussi', private: 'Privé dès le départ', support: 'Aide', 'delete-account': 'Supprimer ton compte', privacy: 'Confidentialité', terms: 'Conditions', languages: 'Langues', pages: 'Pages', english: 'L’aide, la confidentialité et les conditions sont en anglais.' },
  it: { belgium: 'Belgio', soon: 'Presto su App Store e Google Play', fill: 'Tocca per riempire il cestino', also: 'E poi', private: 'Privato fin dall’inizio', support: 'Aiuto', 'delete-account': 'Elimina il tuo account', privacy: 'Privacy', terms: 'Termini', languages: 'Lingue', pages: 'Pagine', english: 'Aiuto, privacy e termini sono in inglese.' },
  es: { belgium: 'Bélgica', soon: 'Pronto en App Store y Google Play', fill: 'Toca para llenar la cesta', also: 'Y además', private: 'Privado desde el principio', support: 'Ayuda', 'delete-account': 'Eliminar tu cuenta', privacy: 'Privacidad', terms: 'Condiciones', languages: 'Idiomas', pages: 'Páginas', english: 'La ayuda, la privacidad y las condiciones están en inglés.' },
  nl: { belgium: 'België', soon: 'Binnenkort in de App Store en op Google Play', fill: 'Tik aan wat in het mandje moet', also: 'En ook', private: 'Privé vanaf het begin', support: 'Hulp', 'delete-account': 'Je account verwijderen', privacy: 'Privacy', terms: 'Voorwaarden', languages: 'Talen', pages: 'Pagina’s', english: 'Hulp, privacy en voorwaarden zijn in het Engels.' },
  pl: { belgium: 'Belgia', soon: 'Wkrótce w App Store i Google Play', fill: 'Dotknij, żeby włożyć coś do koszyka', also: 'A do tego', private: 'Prywatnie od początku', support: 'Pomoc', 'delete-account': 'Usuń konto', privacy: 'Prywatność', terms: 'Regulamin', languages: 'Języki', pages: 'Strony', english: 'Pomoc, prywatność i regulamin są po angielsku.' },
};

/** Name in store-words, picture in the app. The first three are in the basket already. */
const SHELF = [['Tomatoes', 'tomato'], ['Milk', 'milk'], ['Bread', 'bread'], ['Bananas', 'banana'], ['Avocados', 'avocado'], ['Eggs', 'egg'], ['Orange juice', 'orange-juice'], ['Spaghetti', 'spaghetti']];
export const SHELF_PICTURES = SHELF.map(([, file]) => file);
const START = 3;

/** Picture, colour of its basket, and what the store text says about it. */
const BASKETS = [
  ['list', 'blue', (s) => s.shared],
  ['quick', 'purple', (s) => s.sorts],
  ['receipt', 'teal', (s) => s.does[2].says],
  ['pantry', 'green', (s) => s.knows],
  ['recipe', 'blue', (s) => s.does[3].says],
  ['insights', 'purple', (s) => s.does[5].says],
];
const ALSO = [6, 7, 8];

function storeText(language) {
  const md = readFileSync(join(TEXTS, `${language}.md`), 'utf8');
  const part = (heading) => md.split(new RegExp(`^## ${heading}.*$`, 'm'))[1].split(/^## /m)[0].trim();
  const blocks = part('Description').split(/\n\n/);
  const capital = (s) => s.charAt(0).toLocaleUpperCase(language) + s.slice(1);
  const lines = blocks.flatMap((b) => b.split('\n')).filter((l) => l.startsWith('• '));
  if (lines.length !== 9) throw new Error(`${language}.md: expected 9 lines of what Korb does, found ${lines.length}`);
  const about = part('Short description');
  const sentences = (text) => text.split(/(?<=\.)\s+/);
  // "Write the way you talk: … ." "Korb sorts it." "Everyone sees it." "Nobody buys it twice."
  const story = sentences(blocks[1]);
  if (story.length !== 4 || sentences(about).length !== 2) throw new Error(`${language}.md: the page expects four sentences about sharing, and two in the short description`);
  return {
    title: part('Title'),
    about,
    lead: `${blocks[0]} ${sentences(about)[1]}`,
    sorts: story[1],
    shared: `${story[2]} ${story[3]}`,
    knows: blocks[2],
    does: lines.map((l) => {
      const [, name, rest] = l.match(/^• (.+?)\s?: (.+)$/) ?? [null, l.slice(2), ''];
      return { name, says: rest && `${capital(rest)}.` };
    }),
    private: blocks.at(-2).split('\n').at(-1),
    free: blocks.at(-1),
  };
}

export function home(language) {
  const say = WORDS[language];
  const store = storeText(language);
  const t = appWords(language);
  const thing = (name) => esc(THINGS[language][name] ?? name);
  const up = language === 'en' ? '' : '../';
  const counts = SHELF.map((_, i) => t('lists.leftToBuy').replace('%{count}', i + 1));
  const picture = (file) => `${up}pictures/${file}.webp`;
  const inBasket = (from, to) =>
    SHELF.slice(from, to).map(([, file], i) => `<img class="p${from + i}" src="${picture(file)}" alt="" width="224" height="224">`).join('');

  const body = `<section class="hero">
<div class="words">
<h1>${esc(CAPTIONS[language].home)}</h1>
<p class="lead">${esc(store.lead)}</p>
<p class="tag">${esc(say.soon)}</p>
</div>
<form class="fill" autocomplete="off">
<div class="basket green big">
<div class="pile" aria-hidden="true"><span class="handle"></span>
<div class="back">${inBasket(4, 8)}</div>
<div>${inBasket(0, 4)}</div>
</div>
<div class="rim"></div>
<div class="front">
<p class="name">${thing('Weekly shop')}</p>
<output data-none="${esc(t('lists.nothingOnIt'))}" data-counts="${esc(JSON.stringify(counts))}">${esc(counts[START - 1])}</output>
</div>
</div>
<fieldset>
<legend>${esc(say.fill)}</legend>
${SHELF.map(([name, file], i) => `<label><input type="checkbox" id="g${i}"${i < START ? ' checked' : ''}><img src="${picture(file)}" alt="" width="224" height="224"><span>${thing(name)}</span></label>`).join('\n')}
</fieldset>
</form>
</section>
<section class="baskets">
${BASKETS.map(([name, colour, about]) => `<article class="basket ${colour}">
<div class="peek"><span class="handle"></span><img src="${up}pictures/${language}/${name}.webp" alt="" width="640" height="820" loading="lazy"></div>
<div class="rim"></div>
<div class="front">
<h2>${esc(CAPTIONS[language][name])}</h2>
${name === 'quick' ? `<p class="said"><q>${thing('sentence')}</q></p>\n` : ''}<p>${esc(about(store))}</p>
</div>
</article>`).join('\n')}
</section>
<section class="rest">
<div class="paper">
<h2>${esc(say.also)}</h2>
<ul>
${ALSO.map((i) => store.does[i]).map((d) => `<li><strong>${esc(d.name)}</strong>${d.says ? ` ${esc(d.says)}` : ''}</li>`).join('\n')}
<li><strong>${esc(store.free)}</strong></li>
</ul>
</div>
<div class="private">
<h2>${esc(say.private)}</h2>
<p>${esc(store.private)}</p>
<p><a href="${up}privacy/">${esc(say.privacy)}</a> <a href="${up}delete-account/">${esc(say['delete-account'])}</a></p>
</div>
</section>`;
  return { title: store.title, about: store.about, body };
}
