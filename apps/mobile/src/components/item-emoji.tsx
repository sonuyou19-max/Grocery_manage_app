import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ItemCategory } from '@korb/shared';

import { ItemPicture } from '@/components/item-picture';
import { aisleTint } from '@/lib/aisle';
import { emojiFor } from '@/lib/item-emoji';
import { lexiconVersion, subscribeLexicon } from '@/lib/item-lexicon';
import { pictureFor } from '@/lib/item-picture';
import { radii, useTheme } from '@/theme';

/**
 * The little picture in front of an item's name.
 *
 * A photograph of the product when there is one that is certainly right, and the
 * emoji it always drew when there is not — see lib/item-picture for why "not
 * sure" means the emoji. Every screen draws items through this component, so
 * that decision is made once and no two screens can disagree about a tomato.
 *
 * Three things it does that a bare `<Text>{emoji}</Text>` wouldn't:
 *
 * - **Fixed width.** Emoji glyphs vary in advance width, so rendered inline the
 *   names below each other would sit at ragged left edges. A fixed, centred box
 *   keeps the column straight however wide the glyph is.
 * - **Hidden from screen readers.** It is decoration: the item's name is right
 *   next to it and already read out. Announcing "carrot emoji, Carrots" is
 *   noise, so this is skipped in the accessibility tree.
 * - **Repaints when the lexicon learns.** `emojiFor` reads a module-level map
 *   that the AI response fills in a second or two after an unknown item is
 *   added. Without a subscription the row would keep its generic category icon
 *   until something unrelated re-rendered it. useSyncExternalStore is the right
 *   shape here precisely because the map is not React state — it is read during
 *   render by pure code, and threading it through a context would mean changing
 *   every call site of a function that is meant to be callable from anywhere.
 */
export function ItemEmoji({
  name,
  category,
  size = 17,
  /** Dimmed for items already ticked off, matching the muted row text. */
  dim = false,
  /**
   * An explicit glyph, skipping the name lookup.
   *
   * For the callers that already KNOW the emoji and would only lose by asking —
   * the seasonal grid holds a table keyed by produce key, which is right in all
   * seven languages, while `emojiFor` matches translated words and has none of
   * them (every seasonal row used to draw the generic leaf). They still want the
   * fixed width, the hidden-from-screen-readers behaviour and the shared sizing,
   * which is the whole reason this is a prop rather than a second component.
   */
  glyph,
  /**
   * The picture to go with an explicit `glyph`, by file name. For the same
   * callers and the same reason: they know which one they mean, and a key like
   * `sprouts` or `fruit_veg` is not a name anybody typed. Without it, `glyph`
   * draws the glyph.
   */
  picture,
  /**
   * Draw it on a soft tile instead of bare — the leading column of a row.
   *
   * ---------------------------------------------------------------------------
   * Why the tile is the AISLE's colour
   * ---------------------------------------------------------------------------
   *
   * It was a neutral wash, on the argument that every colour on a row already
   * had a job and a tinted tile would borrow one. That stopped being true when
   * the aisles got colours of their own (lib/aisle): the tile under a tomato is
   * now the colour of the sign over the fruit and veg, so it says which section
   * a row belongs to after the sign has scrolled away.
   *
   * What the old argument was protecting still holds, and is worth keeping: the
   * tile must never take a STATUS colour — not the accent, not the browns and
   * reds of running low and overdue.
   *
   * It also gives a column of rows a straight rail to follow. Bare glyphs vary
   * in advance width and in how much ink they carry, so a list of them reads as
   * a ragged left edge however carefully the box is sized.
   *
   * `size` stays the GLYPH's size; the tile is derived from it, so a caller asks
   * for the picture it wants and gets a proportionate frame.
   */
  tile = false,
}: {
  name: string;
  category: ItemCategory;
  size?: number;
  dim?: boolean;
  glyph?: string;
  picture?: string;
  tile?: boolean;
}) {
  useSyncExternalStore(subscribeLexicon, lexiconVersion, lexiconVersion);
  const { scheme } = useTheme();

  const slug = picture ?? (glyph === undefined ? pictureFor(name, category) : null);

  const emoji = (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        styles.glyph,
        { fontSize: size, width: size * 1.45, lineHeight: size * 1.3 },
        dim && !tile && styles.dim,
      ]}
    >
      {glyph ?? emojiFor(name, category)}
    </Text>
  );

  /*
   * The box is the glyph's box exactly, so a row is the same height and its name
   * starts at the same place whichever of the two is in front of it. The picture
   * itself is drawn a little past the top and bottom of that box: a glyph's line
   * height is mostly air, and a photograph shrunk to fit inside it is too small
   * to tell a yoghurt from a cream.
   */
  const mark = slug ? (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        styles.picture,
        { width: size * 1.45, height: size * 1.3 },
        dim && !tile && styles.dim,
      ]}
    >
      <ItemPicture slug={slug} size={size * (tile ? 1.5 : 1.4)} fallback={emoji} />
    </View>
  ) : (
    emoji
  );

  if (!tile) return mark;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        styles.tile,
        {
          width: size * 1.8,
          height: size * 1.8,
          borderRadius: radii.md,
          backgroundColor: aisleTint(category, scheme).bg,
        },
        dim && styles.dim,
      ]}
    >
      {mark}
    </View>
  );
}

const styles = StyleSheet.create({
  glyph: { textAlign: 'center' },
  picture: { alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.45 },
  tile: { alignItems: 'center', justifyContent: 'center' },
});
