import { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassView } from '@/components/glass';
import { Pressable } from '@/components/pressable';
import { Sheet, SheetHandle, useSheetDismiss } from '@/components/sheet';
import { answerAi, mayUseAi, useAiConsent } from '@/lib/ai-consent';
import { isKnown } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { useAuth } from '@/store/auth';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

const ROWS: { icon: ComponentProps<typeof Ionicons>['name']; key: string }[] = [
  { icon: 'paper-plane-outline', key: 'ai.sent' },
  { icon: 'business-outline', key: 'ai.who' },
  { icon: 'basket-outline', key: 'ai.without' },
];

/**
 * What is sent, to whom, and what happens without it. Both answers are buttons
 * of the same size: a no that has to be looked for is not a question.
 */
export function AiQuestion({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  const { colors } = useTheme();
  const t = useT();
  const choose = (yes: boolean) => {
    haptics.tick();
    answerAi(yes);
    onAnswer(yes);
  };
  return (
    <View style={styles.body}>
      <Text style={[type.h2, { color: colors.ink }]} accessibilityRole="header">
        {t('ai.title')}
      </Text>
      {ROWS.map((row) => (
        <View key={row.key} style={styles.row}>
          <Ionicons name={row.icon} size={20} color={colors.accent} />
          <Text style={[type.bodyRegular, styles.grow, { color: colors.ink }]}>{t(row.key)}</Text>
        </View>
      ))}
      <Text style={[type.sub, { color: colors.muted }]}>{t('ai.later')}</Text>
      <View style={styles.answers}>
        <Pressable
          onPress={() => choose(true)}
          accessibilityRole="button"
          style={[styles.answer, { backgroundColor: colors.accent, borderColor: colors.accent }]}
        >
          <Text style={[type.body, { color: colors.accentInk }]}>{t('ai.yes')}</Text>
        </Pressable>
        <Pressable
          onPress={() => choose(false)}
          accessibilityRole="button"
          style={[styles.answer, { borderColor: colors.line }]}
        >
          <Text style={[type.body, { color: colors.ink }]}>{t('ai.no')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Card({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const dismiss = useSheetDismiss();
  return (
    <GlassView
      over="content"
      radius={radii.lg}
      style={[styles.card, { paddingBottom: spacing.lg + insets.bottom }]}
    >
      <SheetHandle />
      {/* What was asked for starts once this window is gone: some of it opens
          another one. */}
      <AiQuestion onAnswer={(yes) => dismiss(() => onAnswer(yes))} />
    </GlassView>
  );
}

/**
 * `ask(go)` runs `go` straight away for somebody who has said yes, and asks
 * everybody else first. `otherwise` runs when the answer was no, or none.
 * `show` asks whatever was said before, for Settings.
 *
 * The screen draws `question` itself. An iPhone refuses a window opened from
 * underneath a screen that is itself presented as one, so it cannot live at the
 * root.
 */
export function useAskAi(): {
  ask: (go: () => void, otherwise?: () => void) => void;
  show: () => void;
  question: ReactNode;
} {
  const allowed = useAiConsent() === 'yes';
  const [waiting, setWaiting] = useState<{ go: () => void; otherwise?: () => void } | null>(null);
  const [open, setOpen] = useState(false);
  return {
    ask: (go, otherwise) => {
      if (allowed) return go();
      setWaiting({ go, otherwise });
      setOpen(true);
    },
    show: () => setOpen(true),
    question: (
      <Sheet
        visible={open}
        onClose={() => {
          setOpen(false);
          if (!mayUseAi()) waiting?.otherwise?.();
          setWaiting(null);
        }}
        scrim
        gutter={0}
        motion="slide"
      >
        <Card
          onAnswer={(yes) => {
            if (yes) waiting?.go();
          }}
        />
      </Sheet>
    ),
  };
}

/**
 * On a list that holds words Korb does not know, under "Other". Sorting them is
 * the one thing an AI does without being told to, so there is no button to ask
 * at, and it is offered once where the words are.
 */
export function AiSortOffer({ names }: { names: string[] }) {
  const { colors } = useTheme();
  const t = useT();
  const { user } = useAuth();
  const answer = useAiConsent();
  const { show, question } = useAskAi();
  // Without an account nothing is sorted by an AI. See resolveCategoryAsync.
  const offer = user != null && answer == null && names.some((name) => !isKnown(name));
  return (
    <>
      {offer && (
        <Pressable
          onPress={show}
          accessibilityRole="button"
          style={[styles.offer, { borderColor: colors.line, backgroundColor: colors.surface }]}
        >
          <Ionicons name="sparkles" size={18} color={colors.accent} />
          <Text style={[type.sub, styles.grow, { color: colors.ink }]}>{t('ai.sort')}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
      )}
      {question}
    </>
  );
}

const styles = StyleSheet.create({
  offer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    marginVertical: spacing.sm,
  },
  card: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, padding: spacing.lg },
  body: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  grow: { flex: 1, minWidth: 0 },
  answers: { gap: spacing.sm, marginTop: spacing.xs },
  answer: {
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
