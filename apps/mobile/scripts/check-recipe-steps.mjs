/**
 * The steps of a recipe, held to the original.
 *
 * Steps from a website are shortened by the AI. This proves, without asking it,
 * that a good answer gets through in all seven languages and that a wrong one
 * does not: another time, another temperature, a food that was never there, a
 * warning gone. Then the helper itself is run with a pretend AI that is right,
 * wrong once, wrong twice, or not there.
 *
 * Run with `pnpm --filter mobile check:recipe-steps`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { COOKED } from './recipes/steps.mjs';

const FUNCTIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'supabase', 'functions');
const cache = new Map();
function load(file, stubs = {}) {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} };
  cache.set(file, mod);
  const js = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (s) => stubs[s] ?? load(resolve(dirname(file), s), stubs));
  return mod.exports;
}

let failures = 0;
let passed = 0;
const say = (ok, name, more = '') => {
  if (ok) passed += 1;
  else {
    failures += 1;
    console.log(`FAIL ${name}${more ? `\n     ${more}` : ''}`);
  }
};
const same = (name, got, want) => say(JSON.stringify(got) === JSON.stringify(want), name, `got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`);
const part = (name) => {
  console.log(`${failures ? '    ' : 'ok  '} ${passed} right so far: ${name}`);
};

const S = load(join(FUNCTIONS, '_shared', 'recipe-steps.ts'));
const P = load(join(FUNCTIONS, '_shared', 'recipe-page.ts'));

/* --------------------------------------------------------------- times */

const TIMES = [
  ['Bake for 25-30 minutes at 180°C (160°C fan, gas 4).', [['25-30 minutes', 1500, 1800]]],
  ['Simmer 1 hour and 15 minutes, then rest 5 min.', [['1 hour and 15 minutes', 4500, 4500], ['5 min', 300, 300]]],
  ['Blend in 30-second bursts.', [['30-second', 30, 30]]],
  ['Bake 1 1/2 hours', [['1 1/2 hours', 5400, 5400]]],
  ['Add a second onion.', []],
  ['Add 5 minced cloves and 2 more mint leaves.', []],
  ['Half an hour later, stir.', [['Half an hour', 1800, 1800]]],
  ['1 Std. 20 Min. bei 200 Grad', [['1 Std. 20 Min', 4800, 4800]]],
  ['Eine Viertelstunde ziehen lassen, dann 1 Stunde backen.', [['Eine Viertelstunde', 900, 900], ['1 Stunde', 3600, 3600]]],
  ['Eine Dreiviertelstunde backen', [['Dreiviertelstunde', 2700, 2700]]],
  ['Anderthalb Stunden schmoren', [['Anderthalb Stunden', 5400, 5400]]],
  ['Cuire 1h30 à 180 °C', [['1h30', 5400, 5400]]],
  ['Laisser une heure et demie au frais', [['une heure et demie', 5400, 5400]]],
  ['Cuire 10 à 12 minutes', [['10 à 12 minutes', 600, 720]]],
  ['Deja 1 hora y media, después 2 o 3 minutos', [['1 hora y media', 5400, 5400], ['2 o 3 minutos', 120, 180]]],
  ['Cuocere per un’ora e mezza', [['un’ora e mezza', 5400, 5400]]],
  ['Lasciate riposare mezz’ora', [['mezz’ora', 1800, 1800]]],
  ['Bak 8 tot 10 minuten, laat een kwartier rusten', [['8 tot 10 minuten', 480, 600], ['een kwartier', 900, 900]]],
  ['Laat anderhalf uur rijzen', [['anderhalf uur', 5400, 5400]]],
  ['Gotuj 1 godz. i 20 min', [['1 godz. i 20 min', 4800, 4800]]],
  ['Piecz godzinę, potem 5-7 minut', [['godzinę', 3600, 3600], ['5-7 minut', 300, 420]]],
  ['Duś przez półtorej godziny', [['półtorej godziny', 5400, 5400]]],
];
for (const [text, want] of TIMES) same(`times in "${text}"`, S.timesIn(text).map((t) => [text.slice(t.at, t.at + t.len), t.from, t.to]), want);
for (const text of ['Stir every 5 minutes', 'Alle 5 Minuten umrühren', 'Remuer toutes les 5 minutes', 'Remueve cada 5 minutos', 'Mescolate ogni 5 minuti', 'Roer elke 5 minuten', 'Mieszaj co 5 minut', 'Take it out 10 minutes before serving', '10 Minuten vor dem Servieren salzen'])
  same(`nothing to wait for in "${text}"`, S.timesIn(text).map((t) => t.wait), [false]);
part('how long, in seven languages');

/* ----------------------------------------------- good answers get through */

const wrongIn = (r, now, lang) => r.was.flatMap((was, i) => S.stepFaults(was, now[i], r.names, r.was.slice(0, i), lang, r.was.slice(i + 1)).map((f) => `${i + 1}: ${f}`));
for (const [lang, r] of Object.entries(COOKED)) {
  same(`${lang}: the language is seen`, S.languageOf(r.was.join('\n')), lang);
  same(`${lang}: a good answer has no faults`, wrongIn(r, r.now, lang), []);
  same(`${lang}: the original has none either`, wrongIn(r, r.was, lang).filter((f) => !/too long|link or a tag/.test(f)), []);
  const ready = S.readySteps(r.now, r.names);
  same(`${lang}: ingredients stand by the step they go into`, ready.map((s) => s.uses), r.uses);
  same(`${lang}: timers`, ready.map((s) => s.timers.map((t) => t.seconds)), r.timers);
  same(`${lang}: it is the same language`, S.sameLanguage(r.was, r.now), true);
  for (const s of ready) for (const t of s.timers) say(/\d|\p{L}{3}/u.test(s.text.slice(t.at, t.at + t.len)), `${lang}: a timer marks its own words`);
  for (const [other, o] of Object.entries(COOKED)) if (other !== lang) same(`${lang} answered in ${other} is refused`, S.sameLanguage(r.was, o.now), false);
}
{
  const names = ['garam masala', 'chicken', 'yogurt', 'garam masala', 'butter'];
  const two = S.readySteps(['Mix the chicken with the yogurt and garam masala.', 'Melt the butter.', 'Stir in the garam masala.'], names);
  same('listed twice, it goes in where it is named the second time', two.map((s) => s.uses), [[0, 1, 2], [4], [3]]);
  const one = S.readySteps(['Mix the chicken with the garam masala.', 'Melt the butter.'], names);
  same('...and named once, both go in there', one.map((s) => s.uses), [[0, 1, 3], [4]]);
}
part('good answers in seven languages, and none in another one');

/* --------------------------------------------------- wrong ones do not */

/** Every way of spoiling one step, where the step has something to spoil. */
const FOREIGN = { en: 'honey', de: 'Honig', fr: 'miel', es: 'miel', it: 'miele', nl: 'honing', pl: 'miodem' };
const spoilt = (now, lang) => {
  const out = [];
  for (const t of S.timesIn(now)) {
    const said = now.slice(t.at, t.at + t.len);
    const put = (x) => (now.slice(0, t.at) + x + now.slice(t.at + t.len)).replace(/\s+/g, ' ');
    if (/\d/.test(said)) out.push(['another time', put(said.replace(/\d+/, (n) => String(Number(n) + 5)))]);
    if (/\d\s*(?:min|Min)/.test(said)) out.push(['another unit', put(said.replace(/min\p{L}*/iu, { en: 'hours', de: 'Stunden', fr: 'heures', es: 'horas', it: 'ore', nl: 'uur', pl: 'godziny' }[lang]))]);
    out.push(['no time', put('')]);
  }
  if (/\d{3}\s?°/.test(now)) {
    out.push(['another temperature', now.replace(/\d{3}(?=\s?°)/, (n) => String(Number(n) + 20))]);
    out.push(['no temperature', now.replace(/\d{3}\s?°\s?C?/, '')]);
  }
  out.push(['a new ingredient', now.replace(/[.!]?$/, ` + ${FOREIGN[lang]}.`)]);
  out.push(['an amount from nowhere', now.replace(/[.!]?$/, ' (750 g).')]);
  return out;
};
let refused = 0;
for (const [lang, r] of Object.entries(COOKED)) {
  r.now.forEach((now, i) => {
    const before = r.was.slice(0, i);
    for (const [how, text] of spoilt(now, lang)) {
      const faults = S.stepFaults(r.was[i], text, r.names, before, lang);
      say(faults.length > 0, `${lang} step ${i + 1}, ${how}, must be refused`, text);
      refused += 1;
    }
    // Every ingredient that comes in here, taken out of the sentence.
    for (const u of r.uses[i]) {
      const without = now.split(/(\p{L}+)/u).filter((w) => !S.namedIn(w, [r.names[u]], lang).length).join('');
      if (without === now) continue;
      say(S.stepFaults(r.was[i], without, r.names, before, lang).length > 0, `${lang} step ${i + 1} without ${r.names[u]} must be refused`, without);
      refused += 1;
    }
  });
}
const REFUSED = [
  ['en', 0, 'Heat the olive oil over high heat. Soften the onion, carrots and celery for 6 to 8 minutes.', 'another heat'],
  ['en', 1, 'Add the garlic for 1 minute.', 'what not to do is gone'],
  ['en', 2, 'Add the broth and chicken and bring to a boil. Cover and simmer on low heat for 25 to 30 minutes.', 'raw chicken'],
  ['en', 2, 'Add the broth and chicken and bring to a boil. Simmer uncovered on low heat for 25 to 30 minutes, until cooked through and no longer pink.', 'the lid is off'],
  ['en', 3, '', 'a step left out'],
  ['de', 1, 'Öl erhitzen und die Hähnchenbrust in Streifen bei starker Hitze 5 Minuten goldbraun braten.', 'hot oil'],
  ['de', 3, 'Kokosmilch angießen und bei mittlerer Hitze 15 Minuten köcheln, bis das Fleisch durchgegart ist.', 'what not to do is gone'],
  ['de', 3, 'Sahne angießen und bei mittlerer Hitze 15 Minuten köcheln, bis das Fleisch durchgegart ist. Nicht sprudelnd kochen.', 'cream for coconut milk'],
  ['fr', 2, 'Battez les oeufs avec la crème et la noix de muscade. Salez.', 'salt after all'],
  ['es', 1, 'Pocha las patatas y la cebolla en el aceite a fuego lento 20 a 25 minutos.', 'hot oil'],
  ['it', 3, 'Versate nello stampo e cuocete a 175 °C per 45 minuti. Aprite il forno dopo mezz’ora.', 'the oven opened'],
  ['nl', 1, 'Bak het gehakt 5 minuten rul op hoog vuur.', 'raw meat'],
  ['pl', 1, 'Odstaw ciasto na 30 minut.', 'what not to do is gone'],
  ['pl', 2, 'Rozgrzej olej i smaż naleśniki na małym ogniu, 2 minuty z każdej strony. Uwaga, olej pryska.', 'another heat'],
];
for (const [lang, i, text, why] of REFUSED) say(S.stepFaults(COOKED[lang].was[i], text, COOKED[lang].names, COOKED[lang].was.slice(0, i), lang).length > 0, `${lang} step ${i + 1} must be refused: ${why}`, text);
const PASSES = [
  ['Serve warm. Enjoy, and tag me!', '', ['Butter']],
  ['Preheat the oven to 350°F (180°C / gas mark 4).', 'Heat the oven to 350°F.', ['Butter']],
  ['Whisk in the two eggs.', 'Whisk in 2 eggs.', ['Eggs']],
  ['Season with salt and pepper if you like. If you don’t have a whisk, a fork will do.', 'Season with salt and pepper.', ['Salt', 'Black pepper']],
  ['Bake 10 minutes. Don’t worry if it cracks.', 'Bake for 10 minutes.', ['Flour']],
  ['Leave for ½ hour.', 'Rest for 30 minutes.', ['Flour']],
];
for (const [was, now, names] of PASSES) same(`"${now}" is fine for "${was}"`, S.stepFaults(was, now, names, [], 'en'), []);
/** Said in other words, and refused by mistake once: seen with real pages in seven languages. */
const FINE = [
  // Short already, so hardly any shorter: that is no fault.
  ['en', 'Peel the squash, halve it, scoop out the seeds and cut the flesh into cubes of about 2 cm. Toss the cubes with the oil, the salt and the chilli flakes in a big roasting tin.', 'Peel and halve the squash, scoop out the seeds and cut the flesh into cubes of about 2 cm. Toss with the oil, salt and chilli flakes in a big roasting tin.', ['squash', 'oil', 'salt', 'chilli flakes']],
  // "with 2" is not gas mark 2.
  ['en', 'Pull the lamb apart with 2 forks.', 'Pull the lamb apart with two forks.', ['lamb shoulder']],
  // On high is high heat, and a lid that is off is uncovered.
  ['en', 'Set the pan over high heat and sear the lamb.', 'Sear the lamb on high.', ['lamb shoulder']],
  ['en', 'Take the lid off and simmer for 20 minutes.', 'Simmer uncovered for 20 minutes.', ['lamb shoulder']],
  // Words out of a name that say nothing by themselves.
  ['en', 'Get all of it ready. Brown the lamb. For other cooking methods see below.', 'Brown the lamb.', ['lamb shoulder', 'all-purpose flour', 'brown sugar', 'cooking salt']],
  ['en', 'Don’t forget to scrape the bottom of the pan.', 'Scrape the bottom of the pan.', ['lamb shoulder']],
  ['de', 'Vergiss nicht, den Topfboden abzukratzen.', 'Den Topfboden abkratzen.', ['Lammschulter']],
  ['fr', 'N’oubliez pas de racler le fond de la casserole.', 'Raclez bien la casserole.', ['agneau']],
  ['nl', 'Vergeet niet om de bodem los te roeren.', 'Roer de bodem los.', ['lamsvlees']],
  ['pl', 'Nie zapomnij zeskrobać spodu garnka.', 'Zeskrob spód garnka.', ['jagnięcina']],
  // A verb that is an ingredient.
  ['de', 'Die Lammschulter mit Salz und Pfeffer einreiben.', 'Die Lammschulter salzen und pfeffern.', ['Lammschulter', 'Salz', 'Pfeffer']],
  ['fr', 'Assaisonner l’agneau avec le sel et le poivre.', 'Saler et poivrer l’agneau.', ['agneau', 'sel', 'poivre']],
  ['it', 'Condite l’agnello con sale e pepe.', 'Salate e pepate l’agnello.', ['agnello', 'sale', 'pepe']],
  ['es', 'Sazona el cordero con sal y pimienta.', 'Salpimienta el cordero.', ['cordero', 'sal', 'pimienta']],
  ['pl', 'Dopraw jagnięcinę solą i pieprzem.', 'Posól i popieprz jagnięcinę.', ['jagnięcina', 'sól', 'pieprz']],
  // The end of a long name, in the plural.
  ['de', 'Die Putenschnitzel flach klopfen und die Kalbsrouladen aufrollen.', 'Putenschnitzel flach klopfen, Rouladen aufrollen.', ['Putenschnitzel', 'Kalbsroulade']],
  // The oven is no four, patience no ten, and generous is not pink.
  ['fr', 'Remettre dans le four chaud pendant 12 minutes.', 'Enfourner au four 12 minutes de plus.', ['agneau']],
  ['fr', 'Enfourner pendant 12 minutes.', 'Mettre au four 12 minutes.', ['agneau']],
  ['es', 'La paciencia es importante: remueve despacio.', 'Ten paciencia y remueve despacio.', ['cordero']],
  ['es', 'Añade una cantidad generosa de comino.', 'Añade el comino.', ['comino']],
  // The bottom of the pan is no broth, and stirring is no honey.
  ['es', 'Cubre la sartén con el aceite.', 'Cubre el fondo de la sartén con aceite.', ['aceite']],
  ['pl', 'Wymieszać wszystko i uformować kulki.', 'Mieszaj, potem formuj kulki.', ['jagnięcina']],
  ['pl', 'Wyrobić ciasto z mąki i wody.', 'Wyrób gładką masę z mąki i wody.', ['mąka', 'masło']],
  ['es', 'Añade el comino y los ajos picados.', 'Añade el comino y el ajo picado.', ['comino', 'dientes de ajo']],
  // What the ingredient is for is not what it is.
  ['it', 'Per i cannelloni al ragù, lavate gli spinaci.', 'Lavate gli spinaci.', ['spinaci', 'sfoglia fresca per cannelloni']],
  ['de', 'Für die Lammschulter die Gewürze im Mörser zerstoßen.', 'Gewürze im Mörser zerstoßen.', ['Lammschulter']],
  ['de', 'Den Topf unter Rühren erhitzen.', 'Den Topf erhitzen, dabei rühren, bis der Alkohol verflogen ist.', ['Lammschulter']],
  // The author's typo, set right.
  ['nl', 'Voeg de gesneden pastinnaak toe.', 'Voeg de pastinaak toe.', ['pastinaak']],
  ['es', 'Déjalo a temperatura media durante hora y media.', 'Cocina a fuego medio una hora y media.', ['cordero']],
  ['es', 'Remueve unos 3 minutitos.', 'Remueve unos 3 minutos.', ['cordero']],
  ['de', 'Bei leicht geöffnetem Deckel 40 Minuten köcheln.', 'Mit leicht offenem Deckel 40 Minuten köcheln.', ['Lammschulter']],
  // Praise for the dish names the dish, not the leek.
  ['de', 'Cremig und herrlich wärmend. Diese Lauchsuppe schmeckt an kalten Tagen.', '', ['Lauch']],
];
FINE.push(
  ['en', 'Pour 1.5 litres of cold water over the beans.', 'Pour 1.5 litres of cold water over the beans.', ['beans']],
  ['en', 'Boil 4 beetroots in water.', 'Boil the beetroots in water.', ['beetroots']],
  ['fr', 'Saler, poivrer', 'Sale et poivre.', ['sel', 'poivre']],
  ['it', 'Salate e pepate la zucca.', 'Sala e pepa la zucca.', ['sale', 'pepe', 'zucca']],
  ['en', 'Add 1/3 of the squash and brown it all over.', 'Add a third of the squash and brown it all over.', ['squash']],
  ['de', 'Den Fond auf ein Drittel einkochen lassen.', 'Fond auf ein Drittel einkochen.', ['Pilzfond']],
  ['en', 'Put it in a preheated oven at 170°C for 25 minutes.', 'Bake in the hot oven at 170°C for 25 minutes.', ['lamb shoulder']],
);
for (const [lang, was, now, names] of FINE) same(`${lang}: "${now || 'nothing'}" is fine for "${was}"`, S.stepFaults(was, now, names, [], lang), []);
/** The same rules, where there is something wrong. */
const NOT_FINE = [
  // Water is not on the list, so how much of it stands nowhere else.
  ['en', 'Pour 1.5 litres of cold water over the beans and bring to the boil.', 'Pour cold water over the beans and bring to the boil.', ['beans']],
  ['de', 'Die Linsen mit 1 Liter Wasser auffüllen und kochen.', 'Die Linsen auffüllen und kochen.', ['Linsen']],
  ['fr', 'Verser 50 cl d’eau sur les lentilles.', 'Verser l’eau sur les lentilles.', ['lentilles']],
  ['es', 'Añade 2 vasos de agua a la calabaza.', 'Añade agua a la calabaza.', ['calabaza']],
  ['it', 'Versa 300 ml di acqua sulla zucca.', 'Versa l’acqua sulla zucca.', ['zucca']],
  ['nl', 'Zet de bonen op met 2 liter water.', 'Zet de bonen op met water.', ['bonen']],
  ['pl', 'Zalej soczewicę 2 szklankami wody.', 'Zalej soczewicę wodą.', ['soczewica']],
  ['de', 'Den Fond um ein Drittel einkochen.', 'Den Fond auf ein Drittel einkochen.', ['Pilzfond']],
  ['de', 'Die Hitze 2/3 zurückdrehen.', 'Die Hitze auf 2/3 zurückdrehen.', ['Linsen']],
  ['en', 'Boil the stock down to a third.', 'Boil the stock down by a third.', ['stock']],
  ['fr', "Laisser réduire d'un tiers.", 'Laisser réduire au tiers.', ['fond']],
  ['es', 'Deja reducir un tercio.', 'Deja reducir a un tercio.', ['caldo']],
  ['fr', 'Enfourner à four chaud à 170°C pour 25 minutes', 'Enfourner à 170°C pendant 25 minutes.', ['agneau']],
  ['de', 'Im vorgeheizten Ofen bei 160 Grad 30 Minuten backen.', 'Im Ofen bei 160 Grad 30 Minuten backen.', ['Lammschulter']],
  ['en', 'Bake at gas mark 4.', 'Bake at gas mark 6.', ['lamb shoulder']],
  ['fr', 'Cuire au four th. 6 pendant 12 minutes.', 'Cuire au four th. 8 pendant 12 minutes.', ['agneau']],
  ['en', 'Set the pan over low heat.', 'Set the pan on high.', ['lamb shoulder']],
  ['en', 'Cover and simmer for 20 minutes.', 'Take off the lid and simmer for 20 minutes.', ['lamb shoulder']],
  ['de', 'Die Lammschulter abspülen.', 'Die Lammschulter abspülen und salzen.', ['Lammschulter']],
  ['es', 'Hornea hasta que el cordero no esté rosa.', 'Hornea el cordero.', ['cordero']],
  ['es', 'Añade cuatro hojas.', 'Añade cinco hojas.', ['cordero']],
  ['fr', 'Ne remuez pas la sauce.', 'Remuez la sauce.', ['agneau']],
  ['de', 'Bei schwacher bis mittlerer Hitze schmoren.', 'Bei mittlerer Hitze schmoren.', ['Lammschulter']],
  ['pl', 'Dodaj mąkę i wymieszaj.', 'Dodaj mąkę i masło, wymieszaj.', ['mąka']],
  ['it', 'Scaldate la padella.', 'Scaldate il brodo nella padella.', ['agnello']],
  ['es', 'Cocina hora y media.', 'Cocina media hora.', ['cordero']],
  ['de', 'Die Pfanne erhitzen.', 'Rapsöl in der Pfanne erhitzen.', ['Lammschulter']],
  ['de', 'Die Pfanne erhitzen und die Lammschulter anbraten.', 'Die Pfanne erhitzen und anbraten.', ['Lammschulter']],
  ['en', 'Stir in the brown sugar.', 'Stir it all.', ['brown sugar']],
  ['en', 'Rub the lamb with the spices and leave it for a while.', 'Rub the lamb. '.repeat(24), ['lamb shoulder']],
];
for (const [lang, was, now, names] of NOT_FINE) say(S.stepFaults(was, now, names, [], lang).length > 0, `${lang}: "${now.slice(0, 60)}" must be refused for "${was}"`);
// One ingredient at two places: which amount goes where has to stay.
const POURED = [
  ['en', 'Pour in 200 ml of the stock and simmer.', 'Pour in the stock and simmer.', 'Pour in 200 ml stock and simmer.', 'Add 1 litre stock and the lentils.', ['vegetable stock', 'red lentils']],
  ['en', 'Whisk 2 tbsp flour into the butter.', 'Whisk the flour into the butter.', 'Whisk half of the flour into the butter.', 'Dust the fish with the remaining flour.', ['plain flour', 'butter', 'cod']],
  ['en', 'Sprinkle 2 tbsp flour over the lamb.', 'Sprinkle the flour over the lamb.', 'Sprinkle 2 tbsp flour over the lamb.', 'Stir in the remaining 2 tbsp flour and 300 ml lamb stock.', ['lamb', 'plain flour', 'lamb stock']],
  ['de', 'Mit 150 ml Fond ablöschen und einkochen.', 'Mit dem Fond ablöschen und einkochen.', 'Mit 150 ml Fond ablöschen, einkochen.', 'Mit 750 ml Fond auffüllen.', ['Pilzfond']],
  ['fr', 'Verser 10 cl de lait sur la farine.', 'Verser le lait sur la farine.', 'Verser 10 cl de lait sur la farine.', 'Ajouter le reste du lait.', ['lait', 'farine']],
  ['es', 'Sofríe la calabaza en 2 cucharadas de aceite.', 'Sofríe la calabaza en el aceite.', 'Sofríe la calabaza en 2 cucharadas de aceite.', 'Aliña con 1 cucharada de aceite.', ['aceite de oliva', 'calabaza']],
  ['it', 'Unisci 50 g di zucchero ai tuorli.', 'Unisci lo zucchero ai tuorli.', 'Unisci metà dello zucchero ai tuorli.', 'Monta gli albumi con lo zucchero rimanente, poi altri 50 g di zucchero.', ['zucchero']],
  ['nl', 'Roer 100 ml room door de saus.', 'Roer de room door de saus.', 'Roer 100 ml room door de saus.', 'Klop de rest van de room stijf.', ['slagroom']],
  ['pl', 'Wlać 100 ml mleka do mąki.', 'Wlej mleko do mąki.', 'Wlej 100 ml mleka do mąki.', 'Dolać resztę mleka.', ['mleko', 'mąka']],
];
for (const [lang, was, bad, good, later, names] of POURED) {
  say(S.stepFaults(was, bad, names, [], lang, [later]).length > 0, `${lang}: "${bad}" must be refused: some goes in later`);
  same(`${lang}: "${good}" says how much`, S.stepFaults(was, good, names, [], lang, [later]), []);
  same(`${lang}: "${bad}" is fine where all of it goes in`, S.stepFaults(was, bad, names, [], lang, []), []);
}
same('the AI is told which amounts stay', S.amountsToKeep('Mit 150 ml Fond ablöschen. 2 EL Mehl und 1 Liter Wasser zugeben.', ['Pilzfond', 'Mehl'], [], ['Mit 750 ml Fond auffüllen.'], 'de'), ['1 Liter Wasser', '150 ml Fond ablöschen']);
same('...and none where the app shows them all', S.amountsToKeep('Mit 150 ml Fond ablöschen. 2 EL Mehl zugeben.', ['Pilzfond', 'Mehl'], [], [], 'de'), []);
part(`${refused + REFUSED.length + NOT_FINE.length + POURED.length} wrong answers refused, ${FINE.length + PASSES.length} right ones that look wrong let through`);

/* ----------------------------------------------------- cutting a wall */

const wall = COOKED.de.was.join(' ');
const cut = S.cutLong([wall]);
say(cut.length >= 3 && cut.every((c) => c.length < 330), 'a wall of text becomes steps', cut.map((c) => c.length).join(', '));
same('and not a word is lost', cut.join(' '), wall);
same('a short step is left alone', S.cutLong(['Mix. Bake. Eat.']), ['Mix. Bake. Eat.']);
const oven = 'Den Teig gut durchkneten und zugedeckt gehen lassen, bis er doppelt so groß ist. Danach auf der bemehlten Fläche rund formen und auf das Blech legen. Mit Wasser bestreichen, mit Mohn bestreuen und mit dem Messer kreuzweise einschneiden. Im heißen Ofen bei 200 Grad auf der 1. Schiene von unten backen. Auf einem Gitter abkühlen lassen und erst dann anschneiden.';
say(S.cutLong([oven]).every((c) => !/ 1\.$/.test(c)) && S.cutLong([oven]).length > 1, '"the 1. shelf" stays in one step', S.cutLong([oven]).join(' | '));
same('numbers inside one long line start a step', S.cutLong(['Grate the beetroot. 2. Add the egg and the flour. 3. Fry in the oil.']), ['Grate the beetroot.', 'Add the egg and the flour.', 'Fry in the oil.']);
same('...and with the first one', S.cutLong(['1. Grate the beetroot. 2. Add the egg.']), ['Grate the beetroot.', 'Add the egg.']);
same('...but not one that counts something', S.cutLong(['Cut each one into 2. Fry them.']), ['Cut each one into 2. Fry them.']);

/* ------------------------------------------- finding them on a page */

const WAS = COOKED.en.was;
const list = COOKED.en.names;
const ld = (instructions, more = {}) => P.scrapeJsonLd(`<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: list, recipeInstructions: instructions, ...more })}</script>`);
const step = (text) => ({ '@type': 'HowToStep', text });
same('a list of steps', ld(WAS.map(step), { totalTime: 'PT1H5M' }), { ...ld(WAS.map(step)), minutes: 65 });
same('...read as they stand', ld(WAS.map(step)).method, WAS);
same('a list of plain strings', ld(WAS).method, WAS);
same('one string with line breaks', ld(WAS.join('\n')).method, WAS);
same('one string with numbers', ld(WAS.map((w, i) => `${i + 1}. ${w}`).join('\n')).method, WAS);
same('one string of tags', ld(`<ol>${WAS.map((w) => `<li>${w}</li>`).join('')}</ol>`).method, WAS);
same('sections keep their title', ld([{ '@type': 'HowToSection', name: 'For the soup', itemListElement: WAS.slice(0, 2).map(step) }, { '@type': 'HowToSection', name: 'To serve:', itemListElement: WAS.slice(2).map(step) }]).method, [`For the soup: ${WAS[0]}`, WAS[1], `To serve: ${WAS[2]}`, WAS[3], WAS[4]]);
same('a list inside a list', ld([{ '@type': 'ItemList', itemListElement: WAS.map(step) }]).method, WAS);
same('a step with a tip inside', ld([{ '@type': 'HowToStep', itemListElement: [{ '@type': 'HowToDirection', text: WAS[0] }, { '@type': 'HowToTip', text: 'Buy my pot.' }] }, step(WAS[1])]).method, WAS.slice(0, 2));
same('only a name', ld([{ '@type': 'HowToStep', name: WAS[0] }]).method, [WAS[0]]);
same('none at all', ld(undefined).method, []);
same('times on the page', ['PT45M', 'PT1H', 'P0DT1H30M', 'PT2H15M0S', '45', '', 'P3D'].map(P.minutesOf), [45, 60, 90, 135, null, null, null]);
same('prep and cooking are added up', ld(WAS, { prepTime: 'PT10M', cookTime: 'PT20M' }).minutes, 30);
const li = (names, attr) => names.map((n) => `<li ${attr}>${n}</li>`).join('');
same('in the tags', P.scrapeMarkup(`<h1>Soup</h1><ul>${li(list, 'itemprop="recipeIngredient"')}</ul><div itemprop="recipeInstructions"><ol>${li(WAS, '')}</ol></div>`).method, WAS);
same('...one tag for each', P.scrapeMarkup(`<h1>Soup</h1><ul>${li(list, 'itemprop="recipeIngredient"')}</ul><ol>${li(WAS, 'itemprop="recipeInstructions"')}</ol>`).method, WAS);
same('by the plugin', P.scrapeMarkup(`<h1>Soup</h1><ul>${li(list, 'class="wprm-recipe-ingredient"')}</ul><ul>${WAS.map((w) => `<li class="wprm-recipe-instruction"><div class="wprm-recipe-instruction-text">${w}</div></li>`).join('')}</ul>`).method, WAS);

const TITLES = { en: ['Ingredients', 'Method'], de: ['Zutaten', 'Zubereitung'], fr: ['Ingrédients', 'Préparation'], es: ['Ingredientes', 'Elaboración'], it: ['Ingredienti', 'Preparazione'], nl: ['Ingrediënten', 'Bereiding'], pl: ['Składniki', 'Sposób przygotowania'] };
const AFTER = { en: 'Notes', de: 'Tipps', fr: 'Conseils', es: 'Consejos', it: 'Consigli', nl: 'Tips', pl: 'Wskazówki' };
for (const [lang, r] of Object.entries(COOKED)) {
  const amounts = r.names.map((n) => `200 g ${n}`);
  const [a, b] = TITLES[lang];
  const page = `<html><body><nav>${'<a href="/">Menu</a>'.repeat(9)}</nav><h1>X</h1><h2>${a}</h2><ul>${li(amounts, '')}</ul><h2>${b}</h2><ol>${li(r.was, '')}</ol><h3>${AFTER[lang]}</h3><p>${r.was[0]}</p><footer><p>Newsletter</p><p>Cookies</p></footer></body></html>`;
  same(`${lang}: under its title on a plain page`, P.stepsIn(P.visibleLines(page), { loose: false }), r.was);
  same(`${lang}: pasted with titles`, P.stepsIn([a, ...amounts, '', b, ...r.was.map((w, i) => `${i + 1}. ${w}`)].join('\n'), { loose: true }), r.was);
  same(`${lang}: pasted, numbered, without a title`, P.stepsIn([...amounts, '', ...r.was.map((w, i) => `${i + 1}) ${w}`)].join('\n'), { loose: true }), r.was);
  same(`${lang}: pasted, only sentences`, P.stepsIn([...amounts, '', ...r.was].join('\n'), { loose: true }), r.was);
}
same('a list alone has no steps', P.stepsIn(list.map((n) => `100 g ${n}`).join('\n'), { loose: true }), []);
same('a page without a title for them neither', P.stepsIn(`Soup\n${list.map((n) => `100 g ${n}`).join('\n')}\nWe love this soup so much, it is our favourite.\nPrint`, { loose: false }), []);
part('steps found in nineteen shapes');

/* ------------------------------------------------------- the helper */

let answers = [];
const calls = [];
class Reader {
  messages = {
    create: async (ask) => {
      calls.push(ask);
      const next = answers.shift();
      if (next == null) throw Object.assign(new Error('overloaded'), { status: 529 });
      return { content: [{ type: 'thinking' }, { type: 'text', text: JSON.stringify({ steps: next }) }], usage: {} };
    },
  };
}
const held = [];
let handler;
globalThis.Deno = { env: { get: () => undefined }, serve: (h) => (handler = h) };
const quiet = console.log;
const purse = { reserveBudget: async (_r, fn, _t, max, model) => (held.push([fn, max, model]), { denied: null, charge: (ask) => ask() }) };
const fresh = (name) => {
  cache.delete(join(FUNCTIONS, name, 'index.ts'));
  let page = '';
  const mod = load(join(FUNCTIONS, name, 'index.ts'), {
    'npm:@anthropic-ai/sdk@0.39.0': { __esModule: true, default: Reader },
    '../_shared/rate-limit.ts': purse,
    './rate-limit.ts': purse,
    // Reading on without the phone is check-recipe-jobs.
    '../_shared/scan-jobs.ts': {},
    '../_shared/safe-fetch.ts': { fetchPage: async () => page },
  });
  const run = handler;
  return {
    mod,
    async ask(body, html = '') {
      page = html;
      calls.length = 0;
      console.log = () => {};
      const res = await run(new Request('http://x', { method: 'POST', body: JSON.stringify(body) })).finally(() => (console.log = quiet));
      return { status: res.status, ...(await res.json()) };
    },
  };
};
const helper = fresh('recipe-steps');
const r = COOKED.en;
const numbered = (texts) => texts.map((text, i) => ({ n: i + 1, text }));
const body = { method: r.was, ingredients: r.names };

answers = [numbered(r.now)];
let got = await helper.ask(body);
same('right at once: one look, by the quick model', [calls.length, calls[0].model, got.steps.map((s) => s.text)], [1, 'claude-haiku-5-5', r.now]);
same('...held at the price of the careful one', held.at(-1).slice(0, 3).filter((_, i) => i !== 1), ['recipe-steps', 'claude-sonnet-5-6']);

const slip = numbered(r.now).map((s) => (s.n === 3 ? { ...s, text: s.text.replace('25 to 30', '15 to 20') } : s));
answers = [slip, [{ n: 3, text: r.now[2] }, { n: 1, text: 'Something else entirely.' }]];
got = await helper.ask(body);
same('wrong once: the careful one mends that step and no other', [calls.length, calls[1].model, got.steps.map((s) => s.text)], [2, 'claude-sonnet-5-6', r.now]);
say(/15 to 20 minutes/.test(calls[1].messages[0].content) && /25-30 minutes\\" is missing/.test(calls[1].messages[0].content), '...and is told what was wrong');
answers = [slip, [{ n: 3, text: slip[2].text }]];
same('wrong twice: no steps at all', (await helper.ask(body)).steps, null);
answers = [numbered(r.now).slice(0, 3), []];
same('cut off in the middle: none either', (await helper.ask(body)).steps, null);
answers = [numbered(COOKED.de.now), numbered(COOKED.de.now)];
same('in another language: none', (await helper.ask(body)).steps, null);
answers = [];
same('not there: try again later', (await helper.ask(body)).status, 503);
same('nothing to do: refused before it costs anything', [(await helper.ask({ method: [], ingredients: r.names })).status, calls.length], [400, 0]);
answers = [];
same('too long to read: no steps, and nothing asked', [(await helper.ask({ method: Array(40).fill('Stir well and wait. '.repeat(25)), ingredients: r.names })).steps, calls.length], [null, 0]);

const importer = fresh('recipe-import');
/** The import asks for ingredients only, and here nobody answers: code reads them. */
const importing = (input, html) => ((answers = []), importer.ask(input, html));
const pasted = `Soup\nServes 4\n${r.names.map((n) => `200 g ${n}`).join('\n')}\n\nMethod\n${r.was.map((w, i) => `${i + 1}. ${w}`).join('\n')}`;
got = await importing({ text: pasted });
same('pasted: the words are the person’s own, every one', got.steps?.map((s) => s.text), r.was);
say(got.method === undefined, 'pasted: nothing to shorten');
say(!JSON.stringify(calls.map((c) => c.messages)).includes('Lift out the chicken'), 'pasted: the AI is not shown the steps');
got = await importing({ url: 'https://example.com/soup' }, `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', totalTime: 'PT50M', recipeIngredient: r.names.map((n) => `200 g ${n}`), recipeInstructions: WAS.map(step) })}</script>`);
same('from a link: to be shortened, and never shown as they are', [got.steps, got.method, got.minutes], [undefined, r.was, 50]);
part('the helper with a pretend AI: right, wrong once, wrong twice, gone');

console.log(failures === 0 ? `\nALL PASS (${passed})` : `\n${failures} FAILURE(S), ${passed} right`);
process.exit(failures === 0 ? 0 : 1);
