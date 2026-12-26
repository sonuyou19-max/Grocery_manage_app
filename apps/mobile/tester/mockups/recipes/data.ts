import type { ItemCategory } from '@korb/shared';

/** Everything on the mockup's screens. All of it invented: no table, no import, no account behind it. */

export interface Ingredient {
  key: string;
  name: string;
  category: ItemCategory;
  /** For the recipe's own number of servings. */
  amount: number;
  unit: string;
  home: boolean;
  /** What Korb would guess after cooking: this one is empty now. */
  empties?: boolean;
}

export interface Step {
  /** Words between stars get the marker pen. */
  text: string;
  uses?: string[];
  timer?: { minutes: number; label: string };
}

export interface Recipe {
  id: string;
  name: string;
  servings: number;
  minutes: number;
  /** Which of the six basket colours its card has along the top. */
  tint: number;
  pins: [string, string, string];
  site: string | null;
  missing: number;
  steps: number;
}

export const RECIPES: Recipe[] = [
  { id: 'soup', name: 'Chicken noodle soup', servings: 2, minutes: 45, tint: 0, pins: ['carrot', 'celery', 'chicken-thighs'], site: 'kitchen.example', missing: 2, steps: 8 },
  { id: 'pasta', name: 'Tomato pasta', servings: 2, minutes: 25, tint: 3, pins: ['tomato', 'spaghetti', 'basil'], site: null, missing: 0, steps: 5 },
  { id: 'biryani', name: 'Vegetable biryani', servings: 4, minutes: 70, tint: 2, pins: ['rice', 'cauliflower', 'cilantro'], site: 'kitchen.example', missing: 4, steps: 11 },
  { id: 'gratin', name: 'Potato gratin', servings: 4, minutes: 80, tint: 1, pins: ['potato', 'cream', 'gruyere-cheese'], site: 'cookbook.example', missing: 1, steps: 0 },
  { id: 'pancakes', name: 'Pancakes', servings: 3, minutes: 20, tint: 4, pins: ['egg', 'flour', 'milk'], site: null, missing: 0, steps: 4 },
  { id: 'salad', name: 'Lentil salad', servings: 2, minutes: 30, tint: 0, pins: ['lentils', 'feta', 'cucumber'], site: 'cookbook.example', missing: 3, steps: 6 },
];

export const SOUP: Ingredient[] = [
  { key: 'chicken', name: 'Chicken thighs', category: 'meat_fish', amount: 400, unit: 'g', home: false, empties: true },
  { key: 'celery', name: 'Celery', category: 'fruit_veg', amount: 2, unit: 'stalks', home: false },
  { key: 'noodles', name: 'Egg noodles', category: 'pantry', amount: 150, unit: 'g', home: true },
  { key: 'carrots', name: 'Carrots', category: 'fruit_veg', amount: 2, unit: '', home: true, empties: true },
  { key: 'onion', name: 'Onion', category: 'fruit_veg', amount: 1, unit: '', home: true },
  { key: 'garlic', name: 'Garlic', category: 'fruit_veg', amount: 2, unit: 'cloves', home: true },
  { key: 'broth', name: 'Chicken broth', category: 'pantry', amount: 1, unit: 'l', home: true, empties: true },
  { key: 'oil', name: 'Olive oil', category: 'pantry', amount: 1, unit: 'tbsp', home: true },
  { key: 'parsley', name: 'Parsley', category: 'fruit_veg', amount: 1, unit: 'bunch', home: true },
];

export const STEPS: Step[] = [
  { text: 'Cut the carrots, celery and onion into small cubes. Slice the garlic.', uses: ['carrots', 'celery', 'onion', 'garlic'] },
  { text: 'Heat the oil in a large pot. Fry the vegetables for *5\u00a0minutes* until soft.', uses: ['oil'], timer: { minutes: 5, label: 'Vegetables' } },
  { text: 'Pour in the broth, add the chicken and bring it to a boil.', uses: ['broth', 'chicken'] },
  { text: 'Turn the heat down, put the lid on and let the soup simmer for *25\u00a0minutes*.', timer: { minutes: 25, label: 'Soup' } },
  { text: 'Lift the chicken out and check that it is *no longer pink* inside. Pull it apart with two forks.' },
  { text: 'Bring the soup back to a boil and cook the noodles in it for *6\u00a0minutes*.', uses: ['noodles'], timer: { minutes: 6, label: 'Noodles' } },
  { text: 'Put the chicken back in and warm it for *2\u00a0minutes*.', timer: { minutes: 2, label: 'Chicken' } },
  { text: 'Chop the parsley, sprinkle it over the soup and serve.', uses: ['parsley'] },
];

export const GRATIN: Ingredient[] = [
  { key: 'gruyere', name: 'Gruyere cheese', category: 'dairy_eggs', amount: 150, unit: 'g', home: false },
  { key: 'potatoes', name: 'Potatoes', category: 'fruit_veg', amount: 1, unit: 'kg', home: true },
  { key: 'cream', name: 'Cream', category: 'dairy_eggs', amount: 400, unit: 'ml', home: true },
  { key: 'garlic', name: 'Garlic', category: 'fruit_veg', amount: 1, unit: 'clove', home: true },
  { key: 'butter', name: 'Butter', category: 'dairy_eggs', amount: 20, unit: 'g', home: true },
];

const PARTS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

export function amountFor(it: Ingredient, from: number, to: number): string {
  const n = (it.amount * to) / from;
  const whole = Math.floor(n);
  const rest = PARTS[String(Math.round((n - whole) * 4) / 4)] ?? '';
  const number = n >= 20 ? String(Math.round(n / 5) * 5) : `${whole || (rest ? '' : 0)}${rest}`;
  const unit = n > 1 && it.unit === 'bunch' ? 'bunches' : n > 1 && it.unit === 'clove' ? 'cloves' : it.unit;
  return unit ? `${number} ${unit}` : number;
}
