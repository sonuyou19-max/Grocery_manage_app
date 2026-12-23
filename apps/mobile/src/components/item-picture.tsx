import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';

import { PICTURE_FILES } from '@/lib/picture-files';

/**
 * One product picture, at the size asked for.
 *
 * The files are square, transparent and trimmed so that every subject fills its
 * frame by about the same amount — a lemon and a baguette sit level in a column
 * without either being measured here.
 *
 * `fallback` is what to draw if there is no file for the slug, or if it will not
 * load. In a build the pictures are inside the app and neither happens; in Expo
 * Go they are fetched from the laptop, where a dropped connection is ordinary,
 * and an empty square beside a name is worse than the emoji it replaced.
 */
export function ItemPicture({
  slug,
  size,
  fallback = null,
}: {
  slug: string;
  size: number;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const file = PICTURE_FILES[slug];
  if (!file || failed === slug) return fallback;
  return (
    <Image
      source={file()}
      // Never the thing that is touched: a swipe or a press that starts on the
      // picture belongs to the row or the card under it.
      style={{ width: size, height: size, pointerEvents: 'none' }}
      contentFit="contain"
      recyclingKey={slug}
      onError={() => setFailed(slug)}
      // Decoration: the item's name is beside it and already read out.
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
