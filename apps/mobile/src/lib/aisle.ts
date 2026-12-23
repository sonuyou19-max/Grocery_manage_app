/**
 * A colour per aisle, for the signs that hang over a section of a list.
 *
 * Wayfinding, not decoration. In a shop you find dairy by the sign long before
 * you can read what is on the shelf, and a list grouped by aisle has the same
 * job: scroll fast, stop at the blue. So the colour belongs to the CATEGORY and
 * is the same everywhere that category appears — the sign, and the tile behind
 * every item from it — in both a list and the shopping screen.
 *
 * It is never the only signal: a sign always carries its name, and a tile
 * always sits beside one. And it is never a status. Nothing here is the green
 * of a tick, the brown of running low or the red of overdue at full strength;
 * the tints are pale enough to sit under a picture without arguing with it.
 *
 * Every pair measures at least 5.8:1, sign text on sign.
 */
import type { ItemCategory } from '@korb/shared';

import type { ColorScheme } from '@/theme';

export interface AisleTint {
  bg: string;
  fg: string;
}

const AISLES: Record<ColorScheme, Record<ItemCategory, AisleTint>> = {
  light: {
    fruit_veg: { bg: '#DDEFD9', fg: '#22642F' },
    bakery: { bg: '#F6E6C8', fg: '#7A4A08' },
    dairy_eggs: { bg: '#DCE8F7', fg: '#23538F' },
    meat_fish: { bg: '#F9DFD8', fg: '#9C2F18' },
    frozen: { bg: '#D6EEF3', fg: '#12606F' },
    pantry: { bg: '#F1E3D3', fg: '#77471F' },
    drinks: { bg: '#E8E0F5', fg: '#5A3A93' },
    household: { bg: '#D8ECE8', fg: '#0F625D' },
    personal_care: { bg: '#F7DDE8', fg: '#97285A' },
    other: { bg: '#E6E9DE', fg: '#4C5646' },
  },
  dark: {
    fruit_veg: { bg: '#21402A', fg: '#9BD8A5' },
    bakery: { bg: '#40321A', fg: '#EFC981' },
    dairy_eggs: { bg: '#1F324C', fg: '#A5C9F2' },
    meat_fish: { bg: '#47261E', fg: '#F2AE9B' },
    frozen: { bg: '#173A43', fg: '#93D5E3' },
    pantry: { bg: '#3D2D20', fg: '#E6BE97' },
    drinks: { bg: '#322848', fg: '#C9B6F0' },
    household: { bg: '#173A37', fg: '#8ED4CB' },
    personal_care: { bg: '#452434', fg: '#F0A9C8' },
    other: { bg: '#2E352A', fg: '#BFC9B4' },
  },
};

export const aisleTint = (category: ItemCategory, scheme: ColorScheme): AisleTint =>
  AISLES[scheme][category] ?? AISLES[scheme].other;
