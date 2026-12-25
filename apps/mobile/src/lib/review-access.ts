/**
 * The way in for the people who review Korb for a store.
 *
 * Korb signs people in with a code sent to their email, and a reviewer cannot
 * open the mailbox. Both stores refuse an app whose reviewer is stuck at the
 * door. So for this one address no email is sent, and the code is one that is
 * set on the account, by hand, in the Supabase dashboard, and written in the
 * review notes. It is not in this repository. docs/store/REVIEW.md has the steps.
 *
 * The account holds invented groceries and nobody's data. Until it is created,
 * and once it is deleted, the address opens nothing.
 */
const REVIEW_EMAIL = 'review@korb.app';

export const isReviewer = (email: string): boolean => email.trim().toLowerCase() === REVIEW_EMAIL;
