import { forwardRef, type ComponentRef } from 'react';
import { Pressable as NativePressable, StyleSheet, type PressableProps } from 'react-native';

/**
 * React Native's Pressable, except that it shows it has been touched.
 *
 * ---------------------------------------------------------------------------
 * Why every button in the app comes through here
 * ---------------------------------------------------------------------------
 *
 * The stock one draws nothing at all on touch unless each caller writes a
 * pressed style, and of the hundred-odd in this app two did. So a tap looked
 * ignored until whatever it did had finished — reported as "I have to stop
 * after clicking for say 0.3 second". The work behind a tap is worth making
 * faster, and it has been, but a button that answers the finger on the way DOWN
 * is what tells you that you hit it.
 *
 * Import this one, not react-native's: check-press-feedback holds the line.
 *
 * ---------------------------------------------------------------------------
 * `dim={false}`
 * ---------------------------------------------------------------------------
 *
 * For the two things that must not fade: a full-screen catcher behind a sheet,
 * and anything with a glass surface INSIDE it — iOS stops drawing the glass
 * while a parent is part-transparent, so the card would flash instead of dim.
 */
export const Pressable = forwardRef<
  ComponentRef<typeof NativePressable>,
  PressableProps & { dim?: boolean }
>(function Pressable({ style, dim = true, ...rest }, ref) {
  return (
    <NativePressable
      ref={ref}
      // Only the pressable itself redraws for this. Its children are the same
      // elements before and after, so React leaves them alone.
      style={(state) => [
        typeof style === 'function' ? style(state) : style,
        dim && state.pressed && styles.pressed,
      ]}
      {...rest}
    />
  );
});

const styles = StyleSheet.create({ pressed: { opacity: 0.55 } });
