import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { LEAF, Meta, PaperCard } from '@/components/recipe-parts';
import { looksLikeUrl } from '@/lib/recipe';
import { siteOf } from '@/lib/recipe-book';
import type { RecipeJob } from '@/lib/recipe-jobs';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/** A card that is still empty: the recipe is being read, or could not be. */
export function WaitingRecipe({ job, onAgain, onForget }: { job: RecipeJob; onAgain: () => void; onForget: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const site = looksLikeUrl(job.input) ? (siteOf(job.input) ?? job.input) : null;

  if (!job.failed) {
    return (
      <PaperCard edge={colors.yolk} inner={styles.row}>
        <ActivityIndicator color={LEAF} />
        <Text style={[type.sub, styles.grow, styles.print]}>
          {site ? t('recipes.coming', { site }) : t('recipes.comingText')}
        </Text>
      </PaperCard>
    );
  }
  return (
    <PaperCard edge={colors.warn} inner={styles.failed}>
      <View style={styles.top}>
        <Text style={[type.h3, styles.grow, styles.print]} numberOfLines={1}>
          {site ?? job.input.split('\n')[0]}
        </Text>
        <Pressable
          onPress={onForget}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          hitSlop={12}
          style={styles.close}
        >
          <Ionicons name="close" size={20} color={FAINT} />
        </Pressable>
      </View>
      <Text style={[type.sub, styles.print]}>{t(`recipe.error.${job.failed}`)}</Text>
      <Pressable
        onPress={onAgain}
        accessibilityRole="button"
        accessibilityLabel={t('errorBoundary.retry')}
        style={styles.link}
      >
        <Meta icon="refresh" color={LEAF} size={15}>
          {t('errorBoundary.retry')}
        </Meta>
      </Pressable>
    </PaperCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  failed: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.xs },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0 },
  print: { color: PRINT },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
