import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  SectionList,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { ReceiptSlip, SLIP_PICTURES } from '@/components/receipt-slip';
import { Safe } from '@/components/safe';
import { SampleReceipt } from '@/components/sample-receipt';
import { byMonth } from '@/lib/receipt-months';
import { useReceiptPictures } from '@/lib/use-receipt-pictures';
import { useReceipts } from '@/lib/use-receipts';
import { useLocale } from '@/store/locale';
import { spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Every receipt this household has scanned.
 *
 * ---------------------------------------------------------------------------
 * Why a receipt is worth keeping after it has been imported
 * ---------------------------------------------------------------------------
 *
 * The import was one pass over a photograph, and some of it was a model's best
 * reading. A price misread, a line matched to the wrong item, a line skipped
 * because the shopper was not sure — every one of those is a wrong number in
 * the purchase log, and the log is what Insights, the burn rate and every price
 * comparison are computed from. Before this screen the only way to find out was
 * to notice the arithmetic looking odd weeks later, and there was nothing to do
 * about it when you did.
 *
 * Re-read on focus rather than subscribed to. See lib/use-receipts: a receipt
 * changes twice in its life, and the change worth catching is the correction
 * the user just made on the screen they came back from.
 */
export default function ReceiptsScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const { t, language, currency, moneyIn } = useLocale();
  const scrollIndicator = useScrollIndicator();
  const { width } = useWindowDimensions();
  /*
   * Open to everyone. The archive is a household's own record of what it
   * imported; the paid step is making a new one. See the scan button in
   * list/[id].
   */
  const { receipts, loading, reload } = useReceipts(LIMIT);
  const picturesOf = useReceiptPictures(SLIP_PICTURES);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const sections = useMemo(
    () =>
      byMonth(receipts, currency, receipts.length >= LIMIT).map((month) => ({
        month,
        key: month.key,
        // Two to a row, so the list can still draw only the rows on screen.
        data: pairs(month.receipts),
      })),
    [receipts, currency],
  );
  const slipW = Math.floor((width - spacing.lg * 2 - spacing.md) / 2);

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => goBack()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
          <Text style={[type.h2, { color: colors.ink }]}>{t('receipts.title')}</Text>
        </View>

        {/*
          Loading and empty are different sentences and only one of them is
          true. A household that has never scanned anything is told what
          scanning is for; one whose query has not come back yet is told
          nothing, because there is nothing yet to say.
        */}
        {loading ? (
          <ActivityIndicator style={styles.spinner} color={colors.accent} />
        ) : (
          <SectionList
            {...scrollIndicator}
            sections={sections}
            keyExtractor={(row) => row[0].id}
            contentContainerStyle={styles.list}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section: { month } }) => (
              <View style={styles.month}>
                <View style={styles.monthName}>
                  <Text style={[type.h1, { color: colors.ink }]} accessibilityRole="header">
                    {month.at == null ? t('receipts.noDate') : monthName(month.at, language)}
                  </Text>
                  <Text style={[type.sub, { color: colors.muted }]}>
                    {t('receipts.count', { count: month.receipts.length })}
                  </Text>
                </View>
                {/* One figure per money. A Swiss receipt is never added to a
                    German one, and says so by standing under it. */}
                <View style={styles.totals}>
                  {month.totals.map((x, i) => (
                    <Text
                      key={x.currency}
                      style={[i === 0 ? type.h2 : type.sub, styles.sum, { color: i === 0 ? colors.ink : colors.muted }]}
                    >
                      {moneyIn(x.cents, x.currency)}
                    </Text>
                  ))}
                </View>
              </View>
            )}
            renderItem={({ item: row }) => (
              <View style={styles.pair}>
                {row.map((r) => (
                  <ReceiptSlip key={r.id} receipt={r} width={slipW} pictures={picturesOf(r.id)} />
                ))}
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.none}>
                <SampleReceipt width={Math.min(width - spacing.xl * 2, 290)} height={290} />
                <EmptyState title={t('receipts.emptyTitle')} body={t('receipts.emptyBody')} />
              </View>
            }
          />
        )}
      </Safe>
    </View>
  );
}

/** As many as anybody scrolls to. Past it the oldest month has no total. */
const LIMIT = 200;

const pairs = <T,>(all: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(all.length / 2) }, (_, i) => all.slice(i * 2, i * 2 + 2));

/** "December", and "December 2025" once that is not this year. With a capital in
 *  the languages that write it small: here it is a heading. */
const monthName = (at: number, language: string): string => {
  const day = new Date(at);
  const name = day.toLocaleDateString(
    language,
    day.getFullYear() === new Date().getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' },
  );
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  spinner: { marginTop: spacing.xl },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  month: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  monthName: { flexShrink: 1 },
  totals: { alignItems: 'flex-end' },
  sum: { fontVariant: ['tabular-nums'] },
  pair: { flexDirection: 'row', gap: spacing.md, paddingBottom: spacing.lg },
  none: { alignItems: 'center', paddingTop: spacing.xl, gap: spacing.lg },
});
