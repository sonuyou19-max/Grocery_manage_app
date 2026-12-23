import type { Translate } from '@/lib/pantry-intel';
import type { List } from '@/store/groceries';

/** "4 to buy", "All bought", "Nothing on it yet". One wording, wherever a list is named. */
export function listStatus(list: List, t: Translate): string {
  if (list.items.length === 0) return t('lists.nothingOnIt');
  const left = list.items.filter((it) => !it.checked).length;
  return left > 0 ? t('lists.leftToBuy', { count: left }) : t('lists.allBought');
}

/** What is sticking out of a list's basket: whatever is still to buy comes first. */
export const pileOf = (list: List) =>
  [...list.items.filter((it) => !it.checked), ...list.items.filter((it) => it.checked)]
    .slice(0, 3)
    .map((it) => ({ key: it.id, name: it.name, category: it.category }));
