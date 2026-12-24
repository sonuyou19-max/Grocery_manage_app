import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { cancelAnimation, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { Receipt } from '@/components/first-run/sets';
import { ItemPicture } from '@/components/item-picture';
import { receiptPaper, shelfFor } from '@/lib/first-run';
import { DURATION } from '@/lib/motion';
import { TOOTH } from '@/lib/receipt-paper';
import { useLocale } from '@/store/locale';

/** Whose groceries the sample is made of: places on the country's own shelf. */
const SAMPLE = [6, 0, 4, 10];

/**
 * The first run's receipt being read, on its own: what the camera is for, shown
 * at the moment the phone asks for it.
 *
 * One pass and it rests, prices lit. A loop would be a picture of waiting.
 */
export function SampleReceipt({ width, height }: { width: number; height: number }) {
  const { region } = useLocale();
  const still = useReducedMotion();
  const cast = useMemo(() => {
    const shelf = shelfFor(region);
    return SAMPLE.map((i) => shelf[i]);
  }, [region]);
  const paper = receiptPaper({ set: { x: 0, y: TOOTH, w: width, h: height - TOOTH * 2 }, tight: height < 260 }, cast);

  const scan = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    scan.value = withDelay(DURATION.travel, withTiming(1, { duration: DURATION.sweep }));
    return () => cancelAnimation(scan);
  }, [scan, still]);

  return (
    <View
      style={{ width, height }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Receipt paper={paper} cast={cast} scan={scan} />
      {cast.map((good, i) => {
        const at = paper.placeOf(i);
        return (
          <View key={good.slug} style={{ position: 'absolute', left: at.x - at.size / 2, top: at.y - at.size / 2 }}>
            <ItemPicture slug={good.slug} size={at.size} />
          </View>
        );
      })}
    </View>
  );
}
