/**
 * Which AI the app asks, and how to read what comes back.
 *
 * In one place because the answer to "which model" was measured, not chosen:
 * eighteen awkward receipts, three times each, through the real thing. The model
 * used until then read 31 of 54 exactly right at 3.3 cents a scan. This one, with
 * a little thinking, read 50 at half a cent, and three of the other four were a
 * photo with two prices nobody could read.
 */
export const FAST_MODEL = 'claude-haiku-5-5';

/** For the second look at a receipt that does not add up. */
export const CAREFUL_MODEL = 'claude-sonnet-5-6';

/**
 * Thinking, but only a little.
 *
 * Without any, long receipts went wrong every time and had to be read twice,
 * which took longer than the thinking does. More of it changed nothing but the
 * wait. It counts towards max_tokens, so a limit has to leave room for it.
 *
 * Spread into the request rather than written there: the SDK this app is pinned
 * to is older than the setting, and passes on what it does not know.
 */
export const LOW_EFFORT = { output_config: { effort: 'low' } } as const;

/** What the thinking may add to an answer, on top of the answer's own length. */
export const THINKING_ROOM = 1500;

/**
 * The answer's text: the first TEXT block, which is not always the first block.
 * A reply can open with its thinking.
 */
export function textOf(message: { content: readonly { type: string }[] }): string {
  const block = message.content.find((b) => b.type === 'text') as { text?: string } | undefined;
  return block?.text ?? '';
}
