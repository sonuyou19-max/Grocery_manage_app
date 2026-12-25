import { haptics } from '@/lib/haptics';
import { useEvent } from '@/lib/row';
import { useToast } from '@/components/toast';
import { useGroceries, type Item } from '@/store/groceries';
import { useT } from '@/store/locale';

/**
 * An item leaving its list, and the way back.
 *
 * Deleting is one swipe or one tap, and the row it hits is easily the one below
 * the one that was meant. Nothing asks first, because asking every time would
 * be worse than the mistake; instead the note that says what happened can undo
 * it. Moving to another list gets the same, for the same reason.
 *
 * Both hand back the note as a function rather than showing it themselves: on
 * the item sheet it has to wait until the sheet has gone, because a Modal
 * covers it.
 */
export function useItemLeaving() {
  const { deleteItem, restoreItem, moveItem } = useGroceries();
  const { showToast } = useToast();
  const t = useT();

  // Undo is tapped seconds after the note was made, and has to look at what the
  // lists hold by then: somebody may have added the same milk again.
  const putBack = useEvent((listId: string, item: Item) => {
    haptics.tick();
    restoreItem(listId, item);
  });
  const moveBack = useEvent((from: string, itemId: string, to: string) => {
    haptics.tick();
    moveItem(from, itemId, to);
  });

  const remove = (listId: string, item: Item): (() => void) => {
    deleteItem(listId, item.id);
    return () =>
      showToast(t('listDetail.removed', { item: item.name }), {
        label: t('common.undo'),
        onPress: () => putBack(listId, item),
      });
  };

  const move = (from: string, item: Item, to: { id: string; name: string }): (() => void) => {
    const names = { item: item.name, list: to.name };
    if (moveItem(from, item.id, to.id) !== 'moved') {
      return () => showToast(t('itemSheet.moveThere', names));
    }
    return () =>
      showToast(t('itemSheet.moved', names), {
        label: t('common.undo'),
        onPress: () => moveBack(to.id, item.id, from),
      });
  };

  return { remove, move };
}
