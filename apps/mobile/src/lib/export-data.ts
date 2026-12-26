import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { flushOutbox } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

/**
 * One file with everything Korb has about somebody.
 *
 * What is on the server comes through the same rules as the rest of the app, so
 * the file cannot hold more than this person may see. It is all or nothing: a
 * file that silently lacks the receipts is a wrong answer to "what do you know
 * about me", so any table that cannot be read fails the whole thing.
 */

/** Every table a member can read, and what keeps its pages in order. */
export const EXPORT_TABLES = {
  households: 'id',
  household_members: 'user_id',
  household_join_requests: 'id',
  shopping_lists: 'id',
  list_items: 'id',
  pantry_items: 'id',
  consumption_events: 'id',
  price_entries: 'id',
  receipts: 'id',
  recipes: 'id',
  household_recaps: 'household_id',
  subscriptions: 'user_id',
} as const;

/** The server sends no more than this at once, whatever is asked for. */
const PAGE = 1000;

async function readAll(table: keyof typeof EXPORT_TABLES): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(EXPORT_TABLES[table])
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * What this phone keeps for this person. Copies of the server's rows are left
 * out, being in the file already, and so is anything filed under somebody else:
 * two people may have used this phone.
 */
export function isMineOnPhone(key: string, userId: string | null): boolean {
  if (!key.startsWith('korb.') || /\.cloud\./.test(key)) return false;
  return (key.match(UUID) ?? []).every((id) => id.toLowerCase() === userId?.toLowerCase());
}

async function onThisPhone(userId: string | null): Promise<Record<string, unknown>> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => isMineOnPhone(k, userId)).sort();
  const out: Record<string, unknown> = {};
  for (const [key, value] of await AsyncStorage.multiGet(keys)) {
    try {
      out[key] = JSON.parse(value ?? 'null');
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export interface ExportUser {
  id: string;
  email?: string;
  created_at?: string;
}

/** The text of the file. `about` is the note at the top, in the reader's language. */
export async function collectMyData(user: ExportUser | null, about: string): Promise<string> {
  // Changes still waiting for signal belong in it too.
  if (user) await flushOutbox(4000);
  const server: Record<string, unknown[]> = {};
  if (user) {
    const tables = Object.keys(EXPORT_TABLES) as Array<keyof typeof EXPORT_TABLES>;
    const rows = await Promise.all(tables.map(readAll));
    tables.forEach((table, i) => (server[table] = rows[i]));
  }
  return JSON.stringify(
    {
      about,
      exportedAt: new Date().toISOString(),
      account: user && { id: user.id, email: user.email, createdAt: user.created_at },
      onOurServer: server,
      onThisPhone: await onThisPhone(user?.id ?? null),
    },
    null,
    2,
  );
}

/** Hand the file over: the phone's own share sheet, or a download in a browser. */
export async function shareMyData(text: string, title: string): Promise<void> {
  const name = `korb-${new Date().toISOString().slice(0, 10)}.json`;

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  // Required here, not above: both reach for their native half when loaded, and
  // a build from before they were added must still open.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const file = new File(Paths.cache, name);
  try {
    file.create({ overwrite: true });
    await file.write(text);
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: title,
    });
  } finally {
    // It is the whole household's shopping in plain text. On Android the other
    // app may still be reading it, so there the next export or the system's own
    // cleaning of the cache removes it.
    if (Platform.OS === 'ios' && file.exists) file.delete();
  }
}
