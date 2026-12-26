# The saved recipes

75 recipes in the seven languages of the app, about 1,600 ingredient names, and
what must come out of each. They are here so that every change to the recipe import
can be tested against the same recipes as the last one.

    cd apps/mobile
    node scripts/check-recipe-set.mjs              # everything, about 3 seconds
    node scripts/check-recipe-set.mjs pl           # one language
    node scripts/check-recipe-set.mjs pl-bigos --show   # what the app shows for one recipe
    node scripts/check-recipe-set.mjs --unknown    # names without a photo or a section

`ALL PASS` means nothing changed for the worse. It is part of `pnpm check:all`.

No AI is called and nothing is paid for. The real import function and the real
app code run; only the web page and the AI are stood in for.

## What the real AI said

The real AI was asked about every recipe once, on 25 December 2026, for 5.5
cents. `answers.json` has its answers word for word, and `recorded` in the test
replays them for free.

They are its answers to the instructions of that day. When `SYSTEM_PROMPT` in
`recipe-import/index.ts` or the model changes, or a recipe is added, the test
says so in a NOTE. Then ask again with `record.mjs`. **That costs money** (about
6 cents for all) and needs a temporary function on the server; the top of the
file says how. Recipes it has already answered are not asked again.

A new answer may use another word that is just as good. Read the differences, and
allow the good ones as below. The rest are to be fixed.

## What is tested

Every recipe goes through the recorded answers, and through five made-up kinds of
AI, from good to useless:

| | |
|---|---|
| careful | does what it is asked |
| joined | puts number and measure in one field |
| silent | leaves the amounts out |
| absent | does not answer: the service is down or the day's limit is reached |
| translated | gives every name in the wrong language |

The recipes that are web pages also go through ten kinds of page: recipe data
that is broken, hidden, old-fashioned or missing, a plugin, a table, plain lines.

`names.txt` is ingredients on their own, and the section each belongs in.

## Adding a recipe

When an import goes wrong, add that recipe first, see it fail, then fix it.
Write it yourself or change the wording: this repository is public, and other
people's recipes are theirs. Put it in the file of its language:

    @ de-kartoffelsuppe
    kind: page
    title: Omas Kartoffelsuppe | Rezept
    name: Omas Kartoffelsuppe
    yield: 4 Portionen -> 4
    - {1} <kg> [Kartoffeln], mehligkochend = 1 kg @ veg
    - {2} <EL~> [Öl] = 30 ml @ pantry
    - [Salz] und [Pfeffer] = - @ pantry + - @ pantry
    - Für den Teig: = skip

| | |
|---|---|
| `~ 2 EL` | at the end: what the cook is told, when the amount to buy does not say it. `&` between two of them |
| `kind` | `page` a page with recipe data, `web` a page without, `text` pasted, `video` under a YouTube video |
| `title` | the title as the page has it; `name` is what the list should be called |
| `yield` | as the page says it `->` how many that is; `null` when it does not say |
| `text:` | any other line of a paste or video: a title, a cooking step, a link |
| `bullet` | the sign before each line of a paste |
| `{1}` | the amount |
| `<kg>` | the measure, with `~` when the thing is liquid |
| `[Kartoffeln]` | the thing to buy |
| `[mąki → mąka]` | after the arrow, what a shopper would write; `→ garlic cloves \| garlic` when either is right. `name:` takes `\|` too |
| `= 1 kg` | what must be on the list; `-` for no amount, a bare number for pieces; `2?` two of them or no amount |
| `@ veg` | the section: veg, dairy, meat, bakery, pantry, frozen, drinks, home, other. `veg\|pantry` when either is right |
| `= skip` | must not be on the list |

## Where the code is

- `supabase/functions/_shared/recipe-page.ts` finds the list on a page or in a text
- `supabase/functions/_shared/recipe-line.ts` reads one line: amount, measure, name
- `supabase/functions/_shared/polish.ts` puts Polish names back in their shelf form
- `supabase/functions/recipe-import/index.ts` puts them together and asks the AI
- `src/lib/recipe.ts` turns the answer into rows
- `src/lib/item-category.ts`, `picture-aisle.ts`, `picture-words.ts` choose section and photo
