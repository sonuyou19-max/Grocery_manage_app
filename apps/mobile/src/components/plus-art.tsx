import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polyline, Rect } from 'react-native-svg';

import { Handle, Pile, type BasketItem } from '@/components/basket';
import { ItemPicture } from '@/components/item-picture';
import { BASKETS } from '@/lib/list-tint';
import { FAINT, PAPER } from '@/lib/receipt-paper';
import { DISPLAY_FONT, radii, useTheme } from '@/theme';

/** One size for all of them, so the text beside them starts on one line. */
const W = 104;
const H = 92;
const GREEN = '#2F8650';
const COIN = '#FFC93C';
const COIN_EDGE = '#C98F0A';

/**
 * What a part of Plus does, drawn with the things the app is made of: the same
 * products, papers, baskets and coins, so the page that sells them looks like
 * what is sold. No prices and no shop names in any of them, because a made-up
 * price beside a real shop is a claim about that shop.
 */
export function PlusArt({ id }: { id: string }) {
  const { scheme } = useTheme();
  const scene = SCENES[id];
  if (!scene) return null;
  return (
    <View
      style={[styles.tile, { backgroundColor: scheme === 'dark' ? '#2B2440' : '#E9E2F5' }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {scene}
    </View>
  );
}

/** The two things the "+" makes, without a tile of their own: they stand on a
 *  door (components/door). */
export function RecipeArt() {
  return <View style={styles.bare}>{SCENES.recipe}</View>;
}
export function BlankArt() {
  const { colors } = useTheme();
  return (
    <View style={styles.bare}>
      <Place left={(W - MINI) / 2} bottom={7}>
        <MiniBasket items={[]} handle={40} />
      </Place>
      <View style={[styles.plus, { backgroundColor: colors.yolk }]}>
        <Ionicons name="add" size={26} color={colors.yolkInk} />
      </View>
    </View>
  );
}

/** The oil, and the line of what it cost. */
function Moves() {
  const { colors } = useTheme();
  return (
    <>
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Polyline
          points="46,64 60,58 72,61 90,24"
          stroke={colors.plusInk}
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <Circle cx={90} cy={24} r={7} fill={COIN} stroke={colors.plusInk} strokeWidth={3} />
      </Svg>
      <Place left={0} bottom={8}>
        <ItemPicture slug="olive-oil" size={58} />
      </Place>
    </>
  );
}

/** Two shops, and what the same basket costs in each: coins, not figures. */
function Cheaper() {
  return (
    <Svg width={W} height={H}>
      <Shop x={8} color="#3B6FC2" coins={5} />
      <Shop x={58} color="#1E8783" coins={2} />
      <Circle cx={93} cy={17} r={9} fill={GREEN} stroke="#FFFFFF" strokeWidth={2} />
      <Path d="M 89 17 l 3 3 l 5 -6" stroke="#FFFFFF" strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Shop({ x, color, coins }: { x: number; color: string; coins: number }) {
  const stripe = 38 / 5;
  return (
    <G x={x}>
      <Rect x={2} y={30} width={34} height={26} fill={PAPER} />
      <Rect x={7} y={38} width={10} height={18} rx={1.5} fill={color} opacity={0.75} />
      <Rect x={21} y={38} width={11} height={10} rx={1.5} fill={color} opacity={0.3} />
      {Array.from({ length: 5 }, (_, i) => (
        <Path
          key={i}
          d={`M ${i * stripe} 18 h ${stripe} v 13 a ${stripe / 2} ${stripe / 2} 0 0 1 ${-stripe} 0 Z`}
          fill={i % 2 ? '#FFFFFF' : color}
        />
      ))}
      {Array.from({ length: coins }, (_, i) => (
        <G key={i} y={78 - i * 5}>
          <Path d="M 8 0 v 4 a 11 4 0 0 0 22 0 v -4 Z" fill={COIN_EDGE} />
          <Ellipse cx={19} cy={0} rx={11} ry={4} fill={COIN} />
        </G>
      ))}
    </G>
  );
}

/** Twelve months, the running one in yellow. */
const MONTHS = [26, 34, 30, 44, 38, 48, 40, 54, 42, 36, 50, 32];
function History() {
  const { colors } = useTheme();
  return (
    <Svg width={W} height={H}>
      {MONTHS.map((h, i) => (
        <Rect
          key={i}
          x={11 + i * 7}
          y={74 - h}
          width={5}
          height={h}
          rx={2}
          fill={i === MONTHS.length - 1 ? COIN : colors.plusInk}
          opacity={i === MONTHS.length - 1 ? 1 : 0.45 + i * 0.05}
        />
      ))}
      <Line x1={9} y1={76} x2={95} y2={76} stroke={colors.plusInk} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/** The list that writes itself. */
function Ready() {
  return (
    <View style={[styles.paper, styles.list]}>
      {['milk', 'banana', 'bread'].map((slug, i) => (
        <View key={slug} style={styles.listRow}>
          <ItemPicture slug={slug} size={20} />
          <View style={[styles.word, { width: [20, 26, 16][i] }]} />
          <View style={styles.tick}>
            <Ionicons name="checkmark" size={10} color="#FFFFFF" />
          </View>
        </View>
      ))}
    </View>
  );
}

const SUPPER: BasketItem[] = [
  { key: 'tomato', name: 'tomato', category: 'fruit_veg' },
  { key: 'garlic', name: 'garlic', category: 'fruit_veg' },
  { key: 'basil', name: 'basil', category: 'fruit_veg' },
];
/** Too small for the slots and corners of the real one (components/basket). */
const MINI = 76;
/** The recipe card, and what was on it in the basket. */
function Recipe() {
  return (
    <>
      <View style={[styles.paper, styles.card]}>
        <View style={styles.cardEdge} />
        {[30, 36, 24].map((w, i) => (
          <View key={i} style={[styles.word, { width: w, height: 3 }]} />
        ))}
      </View>
      <Place right={5} bottom={7}>
        <MiniBasket items={SUPPER} handle={30} />
      </Place>
    </>
  );
}

function MiniBasket({ items, handle }: { items: BasketItem[]; handle: number }) {
  const { scheme } = useTheme();
  const tint = BASKETS[scheme][0];
  return (
    <>
      <Handle width={MINI} height={handle} color={tint.rim} />
      {items.length > 0 ? <Pile items={items} width={MINI} size={19} /> : <View style={{ width: MINI, height: handle - 6 }} />}
      <View style={[styles.rim, { backgroundColor: tint.rim }]} />
      <View style={[styles.front, { backgroundColor: tint.front }]}>
        {[0, 1, 2, 3].map((n) => (
          <View key={n} style={[styles.slot, { backgroundColor: tint.slot }]} />
        ))}
      </View>
    </>
  );
}

/** The regulars, in the order they are bought. */
function Staples() {
  const { scheme } = useTheme();
  const violet = BASKETS[scheme][2];
  return (
    <View style={styles.podium}>
      {(
        [
          ['bread', 22, 2],
          ['milk', 34, 1],
          ['egg', 14, 3],
        ] as const
      ).map(([slug, height, place]) => (
        <View key={slug} style={styles.step}>
          <ItemPicture slug={slug} size={32} />
          <View style={[styles.block, { height, backgroundColor: place === 1 ? violet.front : violet.rim }]}>
            <Text style={[styles.place, height < 20 && { fontSize: 11, lineHeight: 13 }]} maxFontSizeMultiplier={1}>
              {place}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** What is on the shelf, and the share each kind has of it. */
function Mix() {
  const { colors } = useTheme();
  return (
    <View style={styles.mix}>
      <View style={styles.shelfRow}>
        {['broccoli', 'egg', 'bread'].map((slug) => (
          <ItemPicture key={slug} slug={slug} size={29} />
        ))}
      </View>
      <View style={[styles.board, { backgroundColor: colors.plusInk }]} />
      <View style={styles.shares}>
        <View style={{ flex: 5, backgroundColor: GREEN }} />
        <View style={{ flex: 3, backgroundColor: COIN }} />
        <View style={{ flex: 2, backgroundColor: '#CB6322' }} />
      </View>
    </View>
  );
}

/** Coming down, week by week. */
const WEEKS: [number, string][] = [
  [54, '#CB6322'],
  [46, '#D58A2A'],
  [40, '#C2A02C'],
  [28, '#7E9A3C'],
  [18, GREEN],
];
function Eco() {
  const { colors } = useTheme();
  return (
    <>
      <Svg width={W} height={H}>
        {WEEKS.map(([h, fill], i) => (
          <Rect key={i} x={12 + i * 17} y={74 - h} width={12} height={h} rx={4} fill={fill} />
        ))}
        <Line x1={9} y1={76} x2={95} y2={76} stroke={colors.plusInk} strokeWidth={2} strokeLinecap="round" />
      </Svg>
      <Place right={7} bottom={36}>
        <Ionicons name="leaf" size={24} color={GREEN} />
      </Place>
    </>
  );
}

function Place({ children, ...at }: { children: ReactNode; left?: number; right?: number; bottom?: number }) {
  return <View style={[styles.place0, at]}>{children}</View>;
}

const SCENES: Record<string, ReactNode> = {
  moves: <Moves />,
  cheaper: <Cheaper />,
  history: <History />,
  vibe: <Ready />,
  recipe: <Recipe />,
  staples: <Staples />,
  pantryMix: <Mix />,
  eco: <Eco />,
};

const styles = StyleSheet.create({
  tile: { width: W, height: H, borderRadius: radii.md, overflow: 'hidden' },
  bare: { width: W, height: H },
  plus: { position: 'absolute', left: W / 2 - 19, top: 26, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  place0: { position: 'absolute' },
  paper: { backgroundColor: PAPER, borderRadius: 6 },
  word: { height: 4, borderRadius: 2, backgroundColor: FAINT, opacity: 0.55 },
  list: { width: 78, height: 76, margin: 8, marginLeft: 13, padding: 5, justifyContent: 'space-between', transform: [{ rotate: '-3deg' }] },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tick: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: 'auto',
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { position: 'absolute', left: 8, top: 8, width: 54, height: 48, padding: 6, gap: 5, overflow: 'hidden', transform: [{ rotate: '-7deg' }] },
  cardEdge: { height: 4, backgroundColor: GREEN, margin: -6, marginBottom: 2 },
  rim: { height: 6, borderRadius: 3, zIndex: 1 },
  front: { height: 26, marginHorizontal: 3, marginTop: -3, paddingTop: 7, borderBottomLeftRadius: 9, borderBottomRightRadius: 9, flexDirection: 'row', justifyContent: 'center', gap: 7 },
  slot: { width: 7, height: 7, borderRadius: 2.5 },
  podium: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 10 },
  step: { alignItems: 'center', width: 30 },
  block: { width: 30, borderTopLeftRadius: 4, borderTopRightRadius: 4, alignItems: 'center', justifyContent: 'center' },
  place: { color: '#FFFFFF', fontFamily: DISPLAY_FONT, fontSize: 15, lineHeight: 18 },
  mix: { flex: 1, justifyContent: 'center', paddingHorizontal: 7 },
  shelfRow: { flexDirection: 'row', justifyContent: 'space-between' },
  board: { height: 4, borderRadius: 2 },
  shares: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', marginTop: 9, gap: 2 },
});
