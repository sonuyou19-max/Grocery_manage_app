type Translate = (key: string, options?: Record<string, unknown>) => string;

/** How many characters a code is. See gen_invite_code in migration 0002. */
export const CODE_LENGTH = 6;

/**
 * Set to the store listing once the app is public (task #117).
 *
 * While empty the invitation tells the recipient to join by code inside the
 * app, which is true and useless-but-honest; a link to nothing would be worse.
 */
const APP_DOWNLOAD_URL = '';

/** What the other person is sent, from wherever the invitation is made. */
export function inviteText(t: Translate, household: { name: string; invite_code: string }): string {
  return [
    t('listDetail.inviteIntro', { name: household.name }),
    '',
    t('listDetail.inviteCode', { code: household.invite_code }),
    '',
    APP_DOWNLOAD_URL ? t('listDetail.inviteGetApp', { url: APP_DOWNLOAD_URL }) : t('listDetail.inviteInApp'),
  ].join('\n');
}

/**
 * The code in whatever was typed or pasted.
 *
 * People paste the whole message, because that is what they were sent. The code
 * is the last thing in it that is six capitals or digits long; anything else is
 * read as a code being typed.
 */
export function codeFrom(text: string): string {
  const whole = text.split(/[^A-Za-z0-9]+/).filter((w) => /^[A-Z0-9]{6}$/.test(w));
  if (whole.length > 0) return whole[whole.length - 1];
  return text.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, CODE_LENGTH);
}
