import { useCallback, useEffect, useState } from 'react';

import { listReceipts, type ReceiptSummary } from '@/lib/receipt-archive';
import { useHousehold } from '@/store/household';

const NONE: ReceiptSummary[] = [];

/**
 * This household's scanned receipts.
 *
 * ---------------------------------------------------------------------------
 * Fetched on focus, not held in a store
 * ---------------------------------------------------------------------------
 *
 * Every other list in this app lives in a context because something writes to
 * it constantly — a tick, a swipe, a housemate's phone. Receipts are written
 * twice in their whole life: once when scanned, once if corrected. A realtime
 * subscription and a cache for that would be machinery guarding against a
 * change that happens about as often as the screen is opened.
 *
 * What it does need is to be re-read when the screen comes back, because the
 * change that matters is the one the user just made two screens away: correct a
 * receipt, come back, and a stale list would still show it as never edited.
 * Hence `reload`, called on focus by the screens that show this.
 */
export function useReceipts(limit = 50): {
  receipts: ReceiptSummary[];
  loading: boolean;
  reload: () => void;
} {
  const { activeId } = useHousehold();
  /*
   * Kept with the household it belongs to. Loading is "nothing has come back for
   * THIS household yet", so an empty household and one that has not replied are
   * never the same sentence, and re-reading on focus leaves the list standing
   * instead of blinking it away behind a spinner.
   */
  const [read, setRead] = useState<{ for: string; rows: ReceiptSummary[] } | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    void listReceipts(activeId, limit).then((rows) => {
      if (alive) setRead({ for: activeId, rows });
    });
    return () => {
      alive = false;
    };
  }, [activeId, limit, nonce]);

  const mine = read != null && read.for === activeId ? read.rows : null;
  return { receipts: mine ?? NONE, loading: activeId != null && mine == null, reload };
}
