import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { ItemPicture } from '@/components/item-picture';
import { PressScale } from '@/components/press-scale';
import { Rule, TornEdge } from '@/components/receipt-paper';
import { haptics } from '@/lib/haptics';
import type { ReceiptSummary } from '@/lib/receipt-archive';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { shopColors, supermarketLabel } from '@/lib/supermarkets';
import { useLocale } from '@/store/locale';
import { DISPLAY_FONT, palette, spacing, type } from '@/theme';

/** The paper is white in dark mode too, so what is printed on it stays dark. */
const ink = palette.light;

/** How many of the goods are drawn. Enough to recognise a shop by. */
export const SLIP_PICTURES = 4;

/**
 * One scanned receipt, as the small piece of paper it was.
 *
 * The shop's colour across the top and the day under it, because those are how a
 * person recognises a receipt. A few of the things that were on it. The total at
 * the foot, because that is how they tell two trips to the same shop apart. And
 * two marks that are only there when they mean something:
 *
 *   EDITED, when the scan has been corrected since, so that a number somebody
 *   checked can be told from one a model read.
 *
 *   DIDN'T ADD UP, carried forward from the import, because this is the screen
 *   from which it can be acted on.
 *
 * A receipt with no stored scan cannot be reopened. It keeps its place, does not
 * press, and is not greyed into looking broken: what it logged is real.
 */
export function ReceiptSlip({
  receipt,
  width,
  pictures,
}: {
  receipt: ReceiptSummary;
  width: number;
  /** Product pictures of what was on it, at most SLIP_PICTURES. */
  pictures: readonly string[];
}) {
  const { t, moneyIn, language } = useLocale();

  const store = supermarketLabel(receipt.storeId ?? receipt.store) ?? t('receipt.unknownStore');
  const shop = shopColors(receipt.storeId ?? receipt.store);
  const date = new Date(receipt.purchasedAt ?? receipt.scannedAt).toLocaleDateString(language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const inner = width - spacing.md * 2;
  // Side by side while they fit, over one another when the paper is narrow.
  const size = 34;
  const step = Math.min(size, (inner - size) / (SLIP_PICTURES - 1));

  const paper = (
    <>
      <View style={[styles.band, { backgroundColor: shop.bg }]}>
        <Text style={[styles.shop, { color: shop.fg }]} numberOfLines={2} maxFontSizeMultiplier={1.2}>
          {store}
        </Text>
      </View>
      <View style={styles.body}>
        <View style={styles.day}>
          <Text style={[type.label, styles.date]} numberOfLines={1}>
            {date}
          </Text>
          {receipt.editedAt != null && (
            <Ionicons name="pencil" size={12} color={FAINT} accessibilityLabel={t('receipts.edited')} />
          )}
        </View>
        <View style={[styles.goods, { height: size }]}>
          {pictures.slice(0, SLIP_PICTURES).map((slug, i) => (
            <View key={slug} style={{ position: 'absolute', left: i * step }}>
              <ItemPicture slug={slug} size={size} />
            </View>
          ))}
          {pictures.length === 0 &&
            [0.7, 0.5, 0.62].map((w, i) => (
              <View key={i} style={styles.blank}>
                <View style={[styles.stroke, { width: `${w * 100}%` }]} />
                <View style={[styles.stroke, styles.strokeEnd]} />
              </View>
            ))}
        </View>
        {!receipt.reconciled && (
          <View style={styles.mark}>
            <Text style={[type.label, { color: ink.yolkInk }]} numberOfLines={2}>
              {t('receipts.didNotAddUp')}
            </Text>
          </View>
        )}
        <View style={styles.foot}>
          <Rule width={inner} />
          <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
            {receipt.totalCents == null ? ' ' : moneyIn(receipt.totalCents, receipt.currency)}
          </Text>
        </View>
      </View>
      <TornEdge width={width} down />
    </>
  );

  if (!receipt.reopenable) {
    return (
      <View
        style={{ width }}
        accessible
        accessibilityLabel={`${store}, ${date}, ${t('receipts.cannotReopen')}`}
      >
        {paper}
      </View>
    );
  }

  return (
    <PressScale
      onPress={() => {
        haptics.tick();
        router.push({ pathname: '/receipt/review', params: { receipt: receipt.id } });
      }}
      accessibilityRole="button"
      accessibilityLabel={t('receipts.openFor', { store, date })}
      style={{ width }}
    >
      {paper}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  band: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  shop: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 17, lineHeight: 20 },
  body: { flexGrow: 1, backgroundColor: PAPER, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.sm },
  day: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  date: { color: FAINT, flexShrink: 1 },
  goods: { justifyContent: 'space-evenly' },
  // Nothing known about what was on it: printed lines, and no pretending.
  blank: { flexDirection: 'row', justifyContent: 'space-between' },
  stroke: { height: 5, borderRadius: 3, backgroundColor: FAINT, opacity: 0.22 },
  strokeEnd: { width: '16%' },
  mark: {
    alignSelf: 'flex-start',
    backgroundColor: ink.yolk,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    transform: [{ rotate: '-2deg' }],
  },
  // At the foot whatever is above it, so two receipts side by side end level.
  foot: { marginTop: 'auto', gap: 4, paddingBottom: 2 },
  total: {
    fontFamily: DISPLAY_FONT,
    fontWeight: 'normal',
    fontSize: 21,
    lineHeight: 27,
    color: PRINT,
    textAlign: 'right',
  },
});
