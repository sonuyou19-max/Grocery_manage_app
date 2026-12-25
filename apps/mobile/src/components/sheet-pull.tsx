import { createContext, useContext, useEffect, useMemo, type ReactElement } from 'react';
import type { ScrollViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { DURATION, rubberBand, SPRING, springTo } from '@/lib/motion';
import { useEvent } from '@/lib/row';

/**
 * Pull a bottom sheet down to close it — from anywhere on it.
 *
 * ---------------------------------------------------------------------------
 * What was wrong
 * ---------------------------------------------------------------------------
 *
 * "To close this screen I pull down but it doesn't close. I need to click on
 * top most bar and then pull." The gesture sat on the grab bar alone, a strip
 * 28pt high, because a pull over the whole card fights the list inside it for
 * the same downward drag. So the list won everywhere else: it stretched, sprang
 * back, and the sheet stayed. Five more sheets had no pull at all, one of them
 * under a painted bar that did nothing.
 *
 * ---------------------------------------------------------------------------
 * How the two share one finger
 * ---------------------------------------------------------------------------
 *
 * Both follow it, and exactly one of them moves:
 *
 *  - the list is at its top, or the finger is not on the list: the sheet moves;
 *  - the list was scrolled when the pull began: the list moves, and stops at
 *    its top. It takes a second pull to close. Carrying straight on would throw
 *    the sheet away under somebody who only wanted to be back at the start.
 *
 * Which is why a list in a sheet has to be a <SheetScrollView>: it says where
 * it is scrolled to, and it does not stretch, or it would move as well.
 *
 * Buttons are safe. Once a pull starts, gesture-handler takes the touch away
 * from React Native, so the button it began on is not pressed on release.
 */

/** Past this many points, or thrown faster than this many a second, it goes. */
const FAR = 110;
const FAST = 800;
/** How much further a folding sheet travels while it fades. */
const FOLD = 120;

export interface SheetPull {
  pan: ReturnType<typeof Gesture.Pan>;
  list: ReturnType<typeof Gesture.Native>;
  /** How far the list inside is scrolled. */
  scrolled: SharedValue<number>;
  /** The finger came down on that list, rather than on the header or a button row. */
  onList: SharedValue<boolean>;
  /** The sheet is the one that moves. */
  pulling: SharedValue<boolean>;
}

const Ctx = createContext<SheetPull | null>(null);

export function useSheetPull({
  y,
  open,
  onClose,
  fold = false,
}: {
  /** How far below its resting place the sheet is. The sheet draws it. */
  y: SharedValue<number>;
  open: boolean;
  onClose: (velocity: number) => void;
  /** The sheet fades where it is instead of sliding out, so it is carried on a little. */
  fold?: boolean;
}): SheetPull {
  const scrolled = useSharedValue(0);
  const onList = useSharedValue(false);
  const pulling = useSharedValue(false);
  /* On its way out. A second pull must not catch it: the screen behind already
     counts it as closed, and it would stay there with nothing to close it. */
  const leaving = useSharedValue(!open);
  const from = useSharedValue(0);
  const close = useEvent(onClose);

  useEffect(() => {
    leaving.value = !open;
    if (open && fold) y.value = 0;
  }, [open, fold, leaving, y]);

  return useMemo(() => {
    const list = Gesture.Native()
      .onTouchesDown(() => {
        onList.value = true;
      })
      .onTouchesUp(() => {
        onList.value = false;
      })
      .onTouchesCancelled(() => {
        onList.value = false;
      });

    const pan = Gesture.Pan()
      // Only a deliberate move down: a tap stays a tap, and a row that scrolls
      // sideways keeps its swipe.
      .activeOffsetY(8)
      .failOffsetX([-20, 20])
      .simultaneousWithExternalGesture(list)
      .onStart((e) => {
        pulling.value = !leaving.value && !(onList.value && scrolled.value > 1);
        if (!pulling.value) return;
        // From where the sheet is, which mid-entrance is not its resting place.
        cancelAnimation(y);
        from.value = e.translationY - y.value;
      })
      .onUpdate((e) => {
        if (!pulling.value) return;
        const down = e.translationY - from.value;
        // Back up past the start: the list scrolls, or the sheet pushes back.
        y.value = down >= 0 ? down : onList.value ? 0 : -rubberBand(-down, 0, 44);
      })
      .onEnd((e, finished) => {
        if (!pulling.value) return;
        pulling.value = false;
        // How far the finger went, not where the sheet is: one that was still
        // arriving is a long way down without anybody having pulled it there.
        if (finished && y.value > 0 && (e.translationY > FAR || e.velocityY > FAST)) {
          leaving.value = true;
          if (fold) {
            y.value = withTiming(y.value + FOLD, {
              duration: DURATION.scrimExit,
              easing: Easing.out(Easing.quad),
            });
          }
          runOnJS(close)(e.velocityY);
        } else {
          // Carrying the speed it was let go at, so it goes on rather than
          // starting again.
          y.value = springTo(0, e.velocityY, SPRING.sheet);
        }
      })
      .onFinalize(() => {
        pulling.value = false;
      });

    return { pan, list, scrolled, onList, pulling };
  }, [close, fold, from, leaving, onList, pulling, scrolled, y]);
}

/** Around the card of a bottom sheet, which must be one native view. */
export function SheetPullArea({ pull, children }: { pull: SheetPull; children: ReactElement }) {
  return (
    <Ctx.Provider value={pull}>
      <GestureDetector gesture={pull.pan}>{children}</GestureDetector>
    </Ctx.Provider>
  );
}

/** The list inside a bottom sheet. See above for why it is not a ScrollView. */
export function SheetScrollView({ children, ...rest }: Omit<ScrollViewProps, 'onScroll' | 'horizontal'>) {
  const pull = useContext(Ctx);
  if (!pull) throw new Error('SheetScrollView must be used within a bottom sheet');
  const { list, onList, pulling, scrolled } = pull;
  const ref = useAnimatedRef<Animated.ScrollView>();

  // A new list starts at its top, whatever the last one was scrolled to.
  useEffect(() => {
    scrolled.value = 0;
    return () => {
      scrolled.value = 0;
      onList.value = false;
    };
  }, [scrolled, onList]);

  const onScroll = useAnimatedScrollHandler((e) => {
    // The sheet has the finger. The list feels it too, and must hold still.
    if (pulling.value && onList.value) {
      if (e.contentOffset.y > 0) scrollTo(ref, 0, 0, false);
      return;
    }
    scrolled.value = e.contentOffset.y;
  });

  return (
    <GestureDetector gesture={list}>
      <Animated.ScrollView {...rest} ref={ref} onScroll={onScroll} bounces={false} overScrollMode="never">
        {children}
      </Animated.ScrollView>
    </GestureDetector>
  );
}
