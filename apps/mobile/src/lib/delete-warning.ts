/**
 * What deleting the account does to each household, one by one.
 *
 * The rule is the server's (`delete_account`, migration 0047): the account
 * leaves every household it is in, an empty one is deleted with everything in
 * it, and one left without an owner goes to whoever joined first. The warning
 * used to pick ONE sentence for all of them, so somebody with a shared
 * household and one of their own was told about the first and lost the second.
 */
export interface Fate<H> {
  /** Nobody else is in it, so it goes too. */
  gone: H[];
  /** Somebody else is in it, so it stays for them. */
  kept: H[];
  /** Its members have not been read. Saying either of the above would be a guess. */
  unsure: H[];
  /** One of the kept ones loses its only owner. */
  handover: boolean;
}

export function householdsAfterDeletion<H extends { id: string }>(
  households: readonly H[],
  membersOf: (id: string) => readonly { user_id: string; role: string }[],
  myId: string,
): Fate<H> {
  const fate: Fate<H> = { gone: [], kept: [], unsure: [], handover: false };
  for (const h of households) {
    const members = membersOf(h.id);
    const others = members.filter((m) => m.user_id !== myId);
    if (members.length === 0) fate.unsure.push(h);
    else if (others.length === 0) fate.gone.push(h);
    else {
      fate.kept.push(h);
      if (!others.some((m) => m.role === 'owner')) fate.handover = true;
    }
  }
  return fate;
}
