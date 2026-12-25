/**
 * For a title in large type that somebody else wrote.
 *
 * One word has nowhere to break but inside itself: "Wocheneinkauf" stood on its
 * basket as "Wocheneinkau" and an "f". It gets smaller instead. Two words or
 * more wrap between them, as they always did.
 */
export const oneWord = (title: string) =>
  /\s/.test(title.trim()) ? null : { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 };
