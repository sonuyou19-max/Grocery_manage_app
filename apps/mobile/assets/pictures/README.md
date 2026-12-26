# Product pictures

From [Ingredient Atlas](https://github.com/ionmesca/ingredient-atlas) v0.1.2,
images and metadata released under CC0-1.0. They are AI-generated, not
photographs of real products.

Changed here: backgrounds removed, damaged cut-outs repaired, trimmed and scaled
so every subject fills its frame about equally, saved at 224 px. About 1,000 of
the original 1,830 are left out (near-duplicates, rare species, US-only cuts,
and a few that show the wrong thing).

`dried-leaves` is the bowl from `dried-mint` without the fresh sprig beside it, for
oregano, sage and other dried herbs that have no picture of their own.

- Which words show which picture: `src/lib/picture-words.ts`
- When a picture is shown at all: `src/lib/item-picture.ts`
- After adding or deleting a file: `pnpm gen:pictures`, then `pnpm check:item-picture`

Keep the total under 900 files. An over-the-air update has a limit on assets per
platform, and going past it fails the whole update.
