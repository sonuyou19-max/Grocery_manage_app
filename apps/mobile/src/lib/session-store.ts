import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * Where the login is kept: in the phone's keychain, not in a plain file.
 *
 * The saved login is as good as the account. It used to sit with the rest of
 * the app's data, where a backup of the phone or anybody with a computer and a
 * cable could read it.
 *
 * Three things the keychain does differently from a file, each handled here:
 *
 *  - It is made for short secrets, and a login is a few thousand characters. So
 *    it goes in in pieces, and a small entry written LAST says which pieces
 *    belong together. An app killed halfway keeps the login it had.
 *  - On an iPhone it outlives the app. Somebody who deletes Korb and installs it
 *    again expects to start over, so an ordinary file marks that this
 *    installation wrote it.
 *  - It can be missing altogether (the browser, an older build). Then the login
 *    is kept as it was before. Losing it would be worse.
 */

type SecureStoreModule = typeof import('expo-secure-store');

let native: SecureStoreModule | null | undefined;
/** Required lazily: it reaches for its native half as soon as it is loaded. */
function keychain(): SecureStoreModule | null {
  if (native !== undefined) return native;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = Platform.OS === 'web' ? null : (require('expo-secure-store') as SecureStoreModule);
  } catch {
    native = null;
  }
  return native;
}

/** Older iPhones refuse more than 2048 bytes; what goes in is plain ASCII. */
const PIECE = 1800;
const HERE_KEY = 'korb.sessionHere.v1';

const pieceKey = (key: string, generation: string, i: number) => `${key}.${generation}.${i}`;

/** "3:2" — generation 3, in two pieces. */
function parseHead(head: string | null): { generation: string; count: number } | null {
  const [, generation, count] = /^(\d+):(\d+)$/.exec(head ?? '') ?? [];
  return generation ? { generation, count: Number(count) } : null;
}

async function dropPieces(store: SecureStoreModule, key: string, head: string | null) {
  const old = parseHead(head);
  if (!old) return;
  for (let i = 0; i < old.count; i++) {
    await store.deleteItemAsync(pieceKey(key, old.generation, i)).catch(() => {});
  }
}

async function read(key: string): Promise<string | null> {
  const store = keychain();
  if (!store) return AsyncStorage.getItem(key);

  // In the plain file: somebody who signed in before the login was kept here, or
  // a keychain that refused the last write. Either way it is the newer one.
  const plain = await AsyncStorage.getItem(key);
  if (plain != null) {
    await write(key, plain);
    return plain;
  }

  const head = await store.getItemAsync(key);
  const at = parseHead(head);
  if (!at) return null;
  if (await AsyncStorage.getItem(HERE_KEY)) {
    const pieces = await Promise.all(
      Array.from({ length: at.count }, (_, i) => store.getItemAsync(pieceKey(key, at.generation, i))),
    );
    if (pieces.every((p) => p != null)) return pieces.join('');
  }
  // Left by an installation that is gone.
  await store.deleteItemAsync(key).catch(() => {});
  await dropPieces(store, key, head);
  return null;
}

async function write(key: string, value: string): Promise<void> {
  const store = keychain();
  if (!store) return AsyncStorage.setItem(key, value);
  try {
    // Everything the client stores is JSON, where an escaped letter is the same
    // letter. A piece then never ends in the middle of one.
    const ascii = value.replace(
      /[^\x20-\x7e]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    const before = await store.getItemAsync(key).catch(() => null);
    const generation = String((Number(parseHead(before)?.generation ?? 0) + 1) % 1_000_000);
    const count = Math.max(1, Math.ceil(ascii.length / PIECE));
    // Not carried to another phone in a backup, and readable while the screen
    // is locked: the app may be woken to renew the login.
    const options = { keychainAccessible: store.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
    for (let i = 0; i < count; i++) {
      await store.setItemAsync(
        pieceKey(key, generation, i),
        ascii.slice(i * PIECE, (i + 1) * PIECE),
        options,
      );
    }
    await AsyncStorage.setItem(HERE_KEY, '1');
    await store.setItemAsync(key, `${generation}:${count}`, options);
    await dropPieces(store, key, before);
    await AsyncStorage.removeItem(key);
  } catch {
    await AsyncStorage.setItem(key, value);
  }
}

async function remove(key: string): Promise<void> {
  const store = keychain();
  if (store) {
    const head = await store.getItemAsync(key).catch(() => null);
    await store.deleteItemAsync(key).catch(() => {});
    await dropPieces(store, key, head);
  }
  await AsyncStorage.removeItem(key);
}

/** One thing at a time: a renewal and a sign-out may come in the same moment. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

export const sessionStore = {
  getItem: (key: string) => inTurn(() => read(key)),
  setItem: (key: string, value: string) => inTurn(() => write(key, value)),
  removeItem: (key: string) => inTurn(() => remove(key)),
};
