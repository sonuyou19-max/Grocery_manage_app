import type { ItemCategory } from '@korb/shared';
import { StyleSheet, Text, View } from 'react-native';

import { GlassView } from '@/components/glass';
import { PressScale } from '@/components/press-scale';
import { SourceArt } from '@/components/receipt-paper';
import { Sheet, SheetHandle, useSheetDismiss } from '@/components/sheet';
import { aisleTint } from '@/lib/aisle';
import { haptics } from '@/lib/haptics';
import { MAX_SHOTS } from '@/lib/receipt-capture';
import type { ReceiptSource } from '@/lib/receipt-source';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * Where is the receipt?
 *
 * ---------------------------------------------------------------------------
 * Why a middle layer at all
 * ---------------------------------------------------------------------------
 *
 * "Scan receipt" used to open the camera, which is right exactly when a till
 * printed something. Increasingly one has not: Colruyt, Carrefour and Aldi will
 * all email a PDF instead, and a shopper who chose the paperless option has a
 * receipt the camera cannot help with. Photographing a phone screen is not a
 * workaround — it is a moiré pattern with prices in it.
 *
 * So the button asks first. Three answers, and the order is the frequency: most
 * receipts are still paper and in your hand, so the camera is the big door on
 * top and the other two share the row under it.
 *
 * ---------------------------------------------------------------------------
 * The sheet decides nothing
 * ---------------------------------------------------------------------------
 *
 * Every door hands off to the same route with a different `source`, and the
 * picking happens there. That is deliberate: the intake screen already owns the
 * progress overlay, the one-message-for-every-failure rule, and the hand-off to
 * the review sheet. A picker launched from here would need all three again, and
 * two copies of "what happens when a scan fails" is how they come to disagree.
 *
 * `useSheetDismiss` rather than onClose-then-navigate: this is inside a Modal,
 * and pushing a route while one is up puts the new screen underneath it on
 * Android. See lib/modal-nav, which exists because that shipped four times.
 */
export function ReceiptSourceSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (source: ReceiptSource) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} scrim gutter={0} motion="slide">
      <Body onPick={onPick} />
    </Sheet>
  );
}

/**
 * Inside the Sheet, so it can call useSheetDismiss.
 *
 * The hook throws outside a <Sheet>, which is the point of it — but that means
 * it cannot be called in the component that renders the Sheet.
 */
function Body({ onPick }: { onPick: (source: ReceiptSource) => void }) {
  const { colors, scheme } = useTheme();
  const { t } = useLocale();
  const dismiss = useSheetDismiss();

  const tint: Record<ReceiptSource, ItemCategory> = { camera: 'fruit_veg', photos: 'dairy_eggs', file: 'bakery' };

  const door = (source: ReceiptSource) => {
    const wide = source === 'camera';
    const aisle = aisleTint(tint[source], scheme);
    return (
      <PressScale
        key={source}
        onPress={() => {
          haptics.tick();
          // Closed FIRST, and the navigation runs once the window is really
          // gone. Every branch here leaves this screen.
          dismiss(() => onPick(source));
        }}
        accessibilityRole="button"
        accessibilityLabel={`${t(`receiptSource.${source}Title`)}. ${t(`receiptSource.${source}Hint`, { max: MAX_SHOTS })}`}
        style={[styles.door, wide ? styles.wide : styles.half, { backgroundColor: aisle.bg }]}
      >
        <SourceArt source={source} size={wide ? 104 : 84} />
        <View style={wide ? styles.grow : styles.under}>
          <Text style={[wide ? type.h2 : type.h3, { color: aisle.fg }]}>{t(`receiptSource.${source}Title`)}</Text>
          <Text style={[type.sub, { color: colors.ink }]}>
            {t(`receiptSource.${source}Hint`, { max: MAX_SHOTS })}
          </Text>
        </View>
      </PressScale>
    );
  };

  return (
    /* GlassView, not Card: a Card is translucent on purpose, and on a sheet that
       means the list underneath reads straight through it. */
    <GlassView over="content" radius={radii.lg} style={styles.card}>
      <SheetHandle />
      <Text style={[type.h2, { color: colors.ink }]} accessibilityRole="header">
        {t('receiptSource.title')}
      </Text>
      {/* Paper in your hand is most of them, so it gets the most room. */}
      {door('camera')}
      <View style={styles.pair}>
        {door('photos')}
        {door('file')}
      </View>
    </GlassView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    padding: spacing.lg,
    gap: spacing.md,
  },
  door: { borderRadius: radii.lg, padding: spacing.md },
  wide: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pair: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1, flexBasis: 0, alignItems: 'center', gap: spacing.sm },
  under: { alignSelf: 'stretch', gap: 2 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
});
