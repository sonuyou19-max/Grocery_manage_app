import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/card';
import { memberColors } from '@/components/member-avatars';
import { NameTag } from '@/components/name-tag';
import { Pressable } from '@/components/pressable';
import { useToast } from '@/components/toast';
import { haptics } from '@/lib/haptics';
import { useHousehold, type JoinRequest } from '@/store/household';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * "Sam is asking to join Smith Family."
 *
 * ---------------------------------------------------------------------------
 * Why this is a card on the first screen and not a settings row
 * ---------------------------------------------------------------------------
 *
 * Somebody is waiting. Every hour this is not seen is an hour a person who was
 * told to enter a code sits looking at "waiting for approval", with no way to
 * tell whether the code was wrong, the app is broken, or they are simply being
 * ignored. A queue nobody visits is worse than no approval step at all: the old
 * behaviour let people in without asking, which was too permissive but at least
 * never left them stranded.
 *
 * So it goes where the app already puts the one other thing it must not let you
 * miss — the top of the lists tab, beside HouseholdNudge — and it cannot be
 * dismissed. Dismissing would leave the request pending and remove the only
 * thing in the app that mentions it.
 *
 * ---------------------------------------------------------------------------
 * What it does NOT do
 * ---------------------------------------------------------------------------
 *
 * It does not send a push notification, and that is a real limit rather than an
 * oversight: this app has no notification infrastructure at all — no tokens, no
 * permission prompt, no server to send from. Until it does, "the owner gets a
 * nudge" means the next time they open Korb, which for a household app is
 * usually the same day and is emphatically not the same as immediately.
 *
 * ---------------------------------------------------------------------------
 * Members see it; only owners can answer it
 * ---------------------------------------------------------------------------
 *
 * The read policy is deliberately the whole household (migration 0042), so a
 * household where one person quietly admits people is not possible. A member
 * who is not the owner sees the request and is told whose decision it is, which
 * is more use than an empty screen and a housemate wondering why nothing
 * happens.
 */
export function JoinRequests({ householdId }: {
  /** Only the ones for this household, on its own page. All of them otherwise. */
  householdId?: string;
} = {}) {
  const { colors } = useTheme();
  const { incomingRequests: all, isOwnerOf, decideRequest, markRequestsSeen } = useHousehold();
  const incomingRequests = householdId ? all.filter((r) => r.household_id === householdId) : all;
  const { showToast } = useToast();
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);

  /*
   * SEEING IT IS THE SIGNAL.
   *
   * Until push is granted — and it is asked for once, politely, and may simply
   * be refused — this is the only thing standing between a requester and total
   * silence. An owner with this card on screen is the event they are waiting
   * for, and it costs one call to say so.
   *
   * Keyed on the households in the queue rather than on the requests, so
   * answering one of three does not re-stamp the other two. The RPC ignores
   * anybody who is not an owner and only ever writes a FIRST sighting, so both
   * halves of "is this worth sending" are decided where they cannot be got
   * wrong by a caller.
   */
  const queued = incomingRequests.map((r) => r.household_id).join(',');
  useEffect(() => {
    for (const id of new Set(queued ? queued.split(',') : [])) markRequestsSeen(id);
  }, [queued, markRequestsSeen]);

  if (incomingRequests.length === 0) return null;

  return (
    <Card>
      <Text style={[type.h2, { color: colors.ink }]}>
        {t('join.queueTitle', { count: incomingRequests.length })}
      </Text>
      <Text style={[type.sub, { color: colors.muted }]}>{t('join.queueHint')}</Text>

      {incomingRequests.map((r) => (
        <Row
          key={r.id}
          request={r}
          /*
           * Whether THIS user owns THIS household, asked per request rather
           * than once: an owner of one household is an ordinary member of
           * another, and the queue mixes them. Asked of the roster the app
           * already holds — the server checks it again on the way in, and this
           * is only deciding which buttons to draw.
           */
          canDecide={isOwnerOf(r.household_id)}
          busy={busy === r.id}
          onDecide={async (approve) => {
            setBusy(r.id);
            haptics.tick();
            const { error } = await decideRequest(r.id, approve);
            setBusy(null);
            if (error) {
              showToast(error);
              return;
            }
            haptics.success();
            showToast(
              approve
                ? t('join.approved', { name: r.display_name })
                : t('join.declined', { name: r.display_name }),
            );
          }}
        />
      ))}
    </Card>
  );
}

function Row({
  request,
  canDecide,
  busy,
  onDecide,
}: {
  request: JoinRequest;
  canDecide: boolean;
  busy: boolean;
  onDecide: (approve: boolean) => void;
}) {
  const { colors } = useTheme();
  const t = useT();

  return (
    <View style={[styles.row, { borderColor: colors.line }]}>
      <View style={[styles.grow, styles.who]}>
        {/* The tag that goes on the basket if the answer is yes. */}
        <NameTag name={request.display_name} color={memberColors([request.user_id]).get(request.user_id) ?? colors.accent} />
        {/*
          The household is named on every row, not just when there are several.
          An owner of one household knows which one this is; an owner of three
          does not, and a row that only sometimes says would be a row you cannot
          learn to read.
        */}
        <Text style={[type.sub, { color: colors.muted }]} numberOfLines={2}>
          {t('join.wantsToJoin', { household: request.household_name })}
        </Text>
      </View>

      {busy ? (
        <ActivityIndicator color={colors.accent} />
      ) : canDecide ? (
        <View style={styles.actions}>
          {/*
            Decline first, approve second, and approve is the filled one.
            Reading order puts the destructive answer where a thumb is least
            likely to be, and the affirmative one is what this card is for —
            somebody the owner invited is at the door.
          */}
          <Pressable
            onPress={() => onDecide(false)}
            accessibilityRole="button"
            accessibilityLabel={t('join.declineFor', { name: request.display_name })}
            style={[styles.btn, { borderColor: colors.line }]}
          >
            <Ionicons name="close" size={18} color={colors.muted} />
          </Pressable>
          <Pressable
            onPress={() => onDecide(true)}
            accessibilityRole="button"
            accessibilityLabel={t('join.approveFor', { name: request.display_name })}
            style={[styles.btn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
          >
            <Ionicons name="checkmark" size={18} color={colors.accentInk} />
          </Pressable>
        </View>
      ) : (
        // Not yours to answer. Said rather than left blank: a member staring at
        // a request with no buttons would reasonably think the app was broken.
        <Text style={[type.label, styles.ownerOnly, { color: colors.muted }]}>
          {t('join.ownerDecides')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  who: { alignItems: 'flex-start', gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  btn: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerOnly: { maxWidth: 96, textAlign: 'right' },
});
