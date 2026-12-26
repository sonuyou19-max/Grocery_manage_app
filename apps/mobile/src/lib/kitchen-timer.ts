import { Platform, Vibration } from 'react-native';

import { notifications } from '@/lib/push';

/**
 * The bell of a kitchen timer.
 *
 * The phone's own notification does the ringing, because it is the only thing
 * that still does when the screen is off or Korb has been closed. The question
 * whether Korb may send one comes with the first timer somebody starts, where
 * the answer is plain. After a no, or where there is no such thing, the timer
 * counts on screen and buzzes.
 */
const CHANNEL = 'timers';

/** Its name, for taking it back, or null when there will be none. */
export async function ringAt(at: number, title: string, body: string): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const Notifications = notifications();
  if (!Notifications) return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: title,
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && canAskAgain) ({ granted, canAskAgain } = await Notifications.requestPermissionsAsync());
    // Somebody took their time over the question.
    if (!granted || at <= Date.now() + 1000) return null;
    return await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  } catch {
    return null;
  }
}

export function unring(note: string | null): void {
  if (!note) return;
  void notifications()?.cancelScheduledNotificationAsync(note).catch(() => {});
}

/** For the hand on the spoon: three long ones, felt through an apron. */
export function buzz(): void {
  try {
    Vibration.vibrate([0, 700, 300, 700, 300, 700]);
  } catch {
    // Not every device can.
  }
}
