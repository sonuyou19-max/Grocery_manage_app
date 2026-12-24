import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

/**
 * Overlapping stack of the people who can see something — the affordance Bring
 * puts on each list card, so you can tell at a glance who a list is shared with.
 *
 * Initials rather than photos: there is no avatar storage in the schema, so a
 * coloured circle with initials is the honest version. The colour is derived
 * from the member's id so a person keeps the same colour everywhere; see
 * memberColors below, which the household page uses too.
 *
 * Renders nothing for a single member — a lone avatar of yourself is noise.
 */

export interface AvatarMember {
  id: string;
  displayName: string;
}

/** White initials clear 4.5:1 on every one. */
const AVATAR_COLORS = ['#3F7A4E', '#96660F', '#8A5A44', '#3B6EA5', '#8455A0'];

const hashOf = (id: string): number => {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash;
};

/**
 * One colour per person, the same on every screen and different from everyone
 * else in the household while there are colours left.
 *
 * The id decides where a person starts, not their place in the list: the
 * household page used to colour by position and the list cards by id, so the
 * same person was green on one and blue on the other. Going by id alone then
 * left two people sharing a colour as often as not in a home of three. So a
 * taken colour moves the next person along, in id order, which gives the same
 * answer whichever screen asks as long as it asks about the whole household.
 */
export function memberColors(ids: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<number>();
  for (const id of [...new Set(ids)].sort()) {
    const start = hashOf(id) % AVATAR_COLORS.length;
    let at = start;
    while (used.has(at) && used.size < AVATAR_COLORS.length) at = (at + 1) % AVATAR_COLORS.length;
    used.add(at);
    out.set(id, AVATAR_COLORS[at]);
  }
  return out;
}

export const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

interface MemberAvatarsProps {
  members: AvatarMember[];
  /** Diameter in px; the overlap and font scale with it. */
  size?: number;
  /** Show at most this many, then a "+N" bubble. */
  max?: number;
}

export function MemberAvatars({ members, size = 26, max = 4 }: MemberAvatarsProps) {
  const { colors } = useTheme();
  if (members.length < 2) return null;

  const tints = memberColors(members.map((m) => m.id));
  const shown = members.slice(0, max);
  const overflow = members.length - shown.length;
  // Overlap by a third so a group reads as a cluster, not a row.
  const overlap = Math.round(size / 3);

  const bubble = (key: string, background: string, label: string, textColor: string, first: boolean) => (
    <View
      key={key}
      style={[
        styles.bubble,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background,
          borderColor: colors.surface,
          marginLeft: first ? 0 : -overlap,
        },
      ]}
    >
      <Text
        style={[styles.text, { color: textColor, fontSize: Math.round(size * 0.4) }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );

  return (
    <View style={styles.row}>
      {shown.map((m, i) =>
        bubble(m.id, tints.get(m.id) ?? AVATAR_COLORS[0], initials(m.displayName), '#FFFFFF', i === 0),
      )}
      {overflow > 0 &&
        bubble('overflow', colors.line, `+${overflow}`, colors.muted, false)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  bubble: {
    alignItems: 'center',
    justifyContent: 'center',
    // A ring in the surface colour is what separates overlapping circles.
    borderWidth: 1.5,
  },
  text: { fontWeight: '800' },
});
