import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { CORNERS } from '@/components/first-run/sets';
import { Paper } from '@/components/receipt-paper';
import { DURATION, SPRING } from '@/lib/motion';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import type { ScanPhase } from '@/lib/receipt-run';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * What a receipt scan looks like while it is happening.
 *
 * ---------------------------------------------------------------------------
 * Their photograph, not a stock illustration
 * ---------------------------------------------------------------------------
 *
 * The obvious build is a downloaded scanning GIF. This shows the shopper the
 * receipt THEY just photographed, with a line travelling down it, and that is a
 * better answer for a reason beyond taste: a generic animation says "something
 * is loading", while their own crumpled receipt under a scan line says "we are
 * reading THAT". If they photographed the sofa by mistake — which is exactly
 * what the first test shot of this feature was — they find out here, four
 * seconds in, instead of at a review sheet full of nothing.
 *
 * It also costs no asset, no dependency and no native rebuild. The line is a
 * gradient bar on the UI thread.
 *
 * ---------------------------------------------------------------------------
 * All of the shots, not the first one
 * ---------------------------------------------------------------------------
 *
 * A long receipt is photographed in up to four sections, and the first version
 * of this showed `shots[0]` for the whole wait. That quietly undid the argument
 * above: three quarters of what was being read never appeared, so "we are
 * reading THAT" was true of a quarter of it, and a bad fourth photograph stayed
 * invisible until the review sheet.
 *
 * So the preview steps through them, one per pass of the line, with the count
 * beside it. Note what the stepping does NOT claim: the model reads all four in
 * a single call, so this is not "now on image 2 of 4" — it is the whole input,
 * shown in turn. The caption stays put, because the phase has not changed.
 *
 * ---------------------------------------------------------------------------
 * The caption tracks real work
 * ---------------------------------------------------------------------------
 *
 * Two phases, because there are two round trips. Inventing five and stepping
 * through them on a timer would look more sophisticated and would start lying
 * the moment a receipt took longer than the timer assumed — "almost done" over
 * a request that has not returned. See ScanPhase.
 *
 * ---------------------------------------------------------------------------
 * Reduce Motion
 * ---------------------------------------------------------------------------
 *
 * A bar sweeping the screen on an endless loop is the specific kind of movement
 * the setting exists for, and this is the app's first animation that never
 * stops on its own. With it on, the line holds still across the middle of the
 * receipt and breathes instead — the screen still reads as busy, and nothing
 * travels.
 */

/** How long one pass down the receipt takes. */
const SWEEP_MS = DURATION.sweep;
/** The light: a line with its glow above and below. */
const BEAM_H = 80;

export function ScanOverlay({
  uris,
  phase,
  label,
}: {
  uris: readonly string[];
  phase: ScanPhase;
  /**
   * What is being read, when there is nothing to look at.
   *
   * A PDF receipt has no photograph behind the sweep — the frame would be an
   * empty rectangle for two minutes, which reads as the app having lost the
   * thing it was given. The filename is the one true thing available to say,
   * and it is the same thing the person picked a moment ago.
   */
  label?: string | null;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const reduced = useReducedMotion();
  // Worked out rather than measured, so the sweep has a distance before layout.
  const window = useWindowDimensions();
  const frameW = Math.min(window.width * 0.72, 300);
  const frameH = Math.round(Math.min(window.height * 0.46, frameW * 1.35));

  const travel = useSharedValue(0);
  const [shown, setShown] = useState(0);

  /*
   * One shot per pass of the line, so the two motions read as one thing rather
   * than competing. A single photograph never cycles — there is nothing to
   * cycle to, and a timer running against a static image is just a timer.
   *
   * The change is a cross-fade (expo-image's `transition`), which is what iOS
   * itself substitutes for movement under Reduce Motion, so this steps in both
   * modes. What that setting is about is travel, and nothing travels here.
   */
  useEffect(() => {
    if (uris.length < 2) return;
    const id = setInterval(
      () => setShown((i) => (i + 1) % uris.length),
      reduced ? 2400 : SWEEP_MS,
    );
    return () => clearInterval(id);
  }, [reduced, uris.length]);

  // A shot removed mid-scan cannot happen — the shutter is behind this overlay
  // — but an index past the end would blank the frame, so it wraps rather than
  // trusting that.
  const uri = uris.length > 0 ? uris[shown % uris.length] : null;

  useEffect(() => {
    travel.value = 0;
    /*
     * One shared value, one loop, ONE cleanup.
     *
     * This was two branches with a `cancelAnimation` in each, which read fine
     * and was quietly weaker: an infinite repeat with no teardown keeps running
     * after unmount, and with the cleanup written twice, losing one of them
     * leaves the other looking like proof that teardown is handled. The style
     * below reads the same value either way, so the branch is about the
     * ANIMATION, not about lifecycle.
     */
    travel.value = reduced
      ? // Parked mid-frame and breathing, rather than travelling.
        withRepeat(withTiming(0.5, { duration: DURATION.breathe }), -1, true)
      : withRepeat(
          withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }),
          -1,
          // Reversing, not restarting: a line that jumps back to the top every
          // pass reads as a stutter, and a receipt is read top to bottom and
          // back again anyway.
          true,
        );
    return () => cancelAnimation(travel);
  }, [reduced, travel]);

  const line = useAnimatedStyle(() =>
    reduced
      ? { transform: [{ translateY: (frameH - BEAM_H) / 2 }], opacity: 0.35 + travel.value * 0.5 }
      : { transform: [{ translateY: travel.value * frameH - BEAM_H / 2 }], opacity: 1 },
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View style={{ width: frameW, height: frameH, marginBottom: spacing.xl }}>
        <View style={styles.frame}>
        {/* The photograph, dimmed so the line reads over it. `contentFit`
            top-anchored: a receipt's identity is its header, and centring a
            long one crops away the shop's name. */}
        {uri ? (
          <Image
            source={{ uri }}
            style={styles.shot}
            contentFit="cover"
            contentPosition="top"
            transition={300}
          />
        ) : (
          /* A file has nothing to photograph, so the paper is drawn and its own
             name is printed at the head of it. */
          <View style={[styles.shot, styles.fileShot, { backgroundColor: colors.surface }]}>
            <Paper width={frameW * 0.74} style={styles.filePaper}>
              {label ? (
                <Text style={styles.fileName} numberOfLines={3}>
                  {label}
                </Text>
              ) : null}
              {[0.62, 0.48, 0.7, 0.4, 0.56].map((w, i) => (
                <View key={i} style={styles.fileLine}>
                  <View style={[styles.ink, { width: `${w * 100}%`, backgroundColor: FAINT, opacity: 0.35 }]} />
                  <View style={[styles.ink, { width: '18%', backgroundColor: PRINT, opacity: 0.7 }]} />
                </View>
              ))}
            </Paper>
          </View>
        )}
        {uri ? <View style={styles.dim} pointerEvents="none" /> : null}

        <Animated.View style={[styles.line, line]} pointerEvents="none">
          <LinearGradient
            colors={['transparent', colors.accent + '88', 'transparent']}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.beam, { backgroundColor: colors.accent }]} />
        </Animated.View>

        {/* Only when there is more than one, and deliberately just the
            numerals: "2 / 4" needs no translating and cannot be misread. */}
        {uris.length > 1 && (
          <View style={styles.count} pointerEvents="none">
            <Text style={[type.label, styles.countText]}>
              {shown + 1} / {uris.length}
            </Text>
          </View>
        )}
        </View>
        <Corners />
      </View>

      <Text style={[type.h2, styles.hint, { color: colors.ink }]} accessibilityLiveRegion="polite">
        {t(phase === 'reading' ? 'receipt.phaseReading' : 'receipt.phaseMatching')}
      </Text>
      <Steps phase={phase} />
      <Text style={[type.sub, styles.hint, { color: colors.muted }]}>
        {t('receipt.phaseHint')}
      </Text>
    </View>
  );
}

/**
 * Two bars for two round trips. The first fills when the reading really is done
 * and the second is the matching, so this says how far along it is without
 * guessing how long is left.
 */
function Steps({ phase }: { phase: ScanPhase }) {
  const { colors } = useTheme();
  const done = useSharedValue(phase === 'reading' ? 0 : 1);
  useEffect(() => {
    done.value = withSpring(phase === 'reading' ? 0 : 1, SPRING.gentle);
    return () => cancelAnimation(done);
  }, [done, phase]);
  // The step you are on is half way along: under way, and no more claimed.
  const first = useAnimatedStyle(() => ({ transform: [{ scaleX: 0.5 + done.value * 0.5 }] }));
  const second = useAnimatedStyle(() => ({ transform: [{ scaleX: done.value * 0.5 }] }));
  return (
    <View style={styles.steps} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[first, second].map((style, i) => (
        <View key={i} style={[styles.step, { backgroundColor: colors.line }]}>
          <Animated.View style={[styles.stepFill, { backgroundColor: colors.accent }, style]} />
        </View>
      ))}
    </View>
  );
}

/** The viewfinder's corners: the same four the first run draws round its receipt. */
function Corners() {
  const { colors } = useTheme();
  return (
    <View style={styles.corners} pointerEvents="none">
      {CORNERS.map((corner, i) => (
        <View key={i} style={[styles.corner, corner, { borderColor: colors.accent }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // The stand-in for a photograph, when what is being read is a file.
  fileShot: { alignItems: 'center', justifyContent: 'center' },
  filePaper: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, gap: spacing.md },
  fileName: { fontSize: 13, lineHeight: 17, fontWeight: '700', color: PRINT, textAlign: 'center' },
  fileLine: { flexDirection: 'row', justifyContent: 'space-between' },
  ink: { height: 7, borderRadius: 4 },
  root: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  frame: { flex: 1, borderRadius: radii.md, overflow: 'hidden' },
  shot: { ...StyleSheet.absoluteFill },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.2)' },
  line: { position: 'absolute', left: 0, right: 0, top: 0, height: BEAM_H, justifyContent: 'center' },
  beam: { height: 4, borderRadius: 2 },
  corners: { position: 'absolute', left: -14, right: -14, top: -14, bottom: -14 },
  corner: { position: 'absolute', width: 30, height: 30 },
  steps: { flexDirection: 'row', gap: spacing.sm, width: 132, marginVertical: spacing.sm },
  step: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  stepFill: { ...StyleSheet.absoluteFill, borderRadius: 3, transformOrigin: 'left center' },
  count: {
    position: 'absolute',
    right: spacing.sm,
    bottom: spacing.sm,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  countText: { color: '#FFFFFF' },
  hint: { textAlign: 'center' },
});
