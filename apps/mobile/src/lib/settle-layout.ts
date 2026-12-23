import { LayoutAnimation } from 'react-native';

import { DURATION } from '@/lib/motion';

/**
 * Let the next change to the layout settle into place instead of jumping.
 *
 * The system preset everybody reaches for runs for 300ms. On a list you are
 * ticking your way down that is 300ms in which the row you want next is still
 * travelling, so you wait for it — which is the app setting the pace. The same
 * easing at the length the rest of the app settles at (lib/motion).
 */
export function settleLayout(): void {
  LayoutAnimation.configureNext(
    LayoutAnimation.create(
      DURATION.settle,
      LayoutAnimation.Types.easeInEaseOut,
      LayoutAnimation.Properties.opacity,
    ),
  );
}
