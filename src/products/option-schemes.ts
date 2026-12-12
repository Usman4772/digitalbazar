/**
 * Product options ("variant schemes").
 *
 * Single source of truth for which option list a product uses (letter sizes,
 * shoe sizes, ring sizes, perfume volume, …, or the partner's own custom
 * list), what the option is called on the storefront, and which values are
 * valid. Any scheme can be used in any category; a category only SUGGESTS one
 * (shown as a subtle hint) — products default to "No size".
 *
 * IDENTICAL COPIES: sij-nest.js/src/products/option-schemes.ts and
 * sij-next.js/app/lib/option-schemes.ts — keep the two in sync.
 *
 * Storage: every color variant keeps its `sizes[]` rows (one row = one
 * purchasable variant id with its own stock). A product WITHOUT options has
 * exactly one row per color whose value is NO_OPTION_VALUE, so carts/orders
 * keep working unchanged.
 */

export const OPTION_SCHEME_IDS = [
  'none',
  // clothing
  'letter',
  'chest',
  'dress',
  'waist',
  'waist-length',
  'fabric',
  'bra',
  'free',
  // kids
  'kids-age',
  // footwear
  'shoe',
  'shoe-kids',
  // jewelry
  'ring',
  'bangle',
  // beauty
  'volume',
  // grocery
  'weight',
  'pack',
  // home
  'dimensions',
  'bed',
  // tech
  'storage',
  'ram',
  'screen',
  'strap',
  // other
  'custom',
] as const;

export type OptionSchemeId = (typeof OPTION_SCHEME_IDS)[number];

/** Row value used by products that have no size/option (colour + quantity only). */
export const NO_OPTION_VALUE = 'Standard';

export const MAX_OPTION_VALUES = 40;
export const MAX_OPTION_VALUE_LENGTH = 30;
export const MAX_OPTION_LABEL_LENGTH = 30;

export type OptionGroupId =
  | 'clothing'
  | 'kids'
  | 'footwear'
  | 'jewelry'
  | 'beauty'
  | 'grocery'
  | 'home'
  | 'tech'
  | 'other';

export type OptionScheme = {
  id: OptionSchemeId;
  /** Partner-facing name of the scheme. */
  name: string;
  /** Storefront label ("Size", "Ring size", …). null = no picker. */
  label: string | null;
  /** Short helper shown under the chips in the partner form. */
  hint: string;
  /** Preset values, in display order. */
  values: readonly string[];
  /** Placeholder for the "add your own" input. */
  customPlaceholder: string;
  /**
   * Normalises a partner-typed custom value, or returns null when it does not
   * fit the scheme (e.g. "abc" as a waist size).
   */
  parseCustom: (raw: string) => string | null;
  /** Small caption under a value chip in the partner form (e.g. "EU 42 · UK 8"). */
  valueHint?: (value: string, compact?: boolean) => string;
};

const clean = (raw: string) => raw.trim().replace(/\s+/g, ' ');
const freeText = (raw: string) => {
  const v = clean(raw);
  return v.length >= 1 &&
    v.length <= MAX_OPTION_VALUE_LENGTH &&
    /^[\p{L}\p{N} .,'"/+&()-]+$/u.test(v)
    ? v
    : null;
};
const intIn = (min: number, max: number) => (raw: string) => {
  const v = clean(raw);
  if (!/^\d{1,3}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? String(n) : null;
};
/** Custom scheme: any visible text (letters of any script, digits, symbols). */
const anyText = (raw: string) => {
  const v = clean(raw);
  const hasBadChar = [...v].some((ch) => ch.charCodeAt(0) < 32 || ch === '\u007f' || ch === '<' || ch === '>');
  return v.length >= 1 && v.length <= MAX_OPTION_VALUE_LENGTH && !hasBadChar ? v : null;
};
const isAdjustable = (raw: string) => clean(raw).toLowerCase() === 'adjustable';
const shoePair = (raw: string) => {
  const m = /^(\d{2}(?:\.5)?)\s*\/\s*(\d{1,2}(?:\.5)?)$/.exec(clean(raw));
  if (!m) return null;
  const eu = Number(m[1]);
  const uk = Number(m[2]);
  return eu >= 15 && eu <= 50 && uk >= 0 && uk <= 15 ? `${m[1]}/${m[2]}` : null;
};

/**
 * Pakistani ring sizes: jewellers in Pakistan use the Indian numbered scale
 * (1–30, roughly inside circumference in mm minus 40). Presets cover the
 * common 6–28 range; 1–30 can be added as custom values.
 */
export const RING_SIZES = Array.from({ length: 23 }, (_, i) => String(i + 6));

const rangeOf = (from: number, to: number, step = 1) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => String(from + i * step));
const num = (v: string) => String(Number(v));
const LETTER_NAMES: Record<string, string> = {
  XS: 'Extra small',
  S: 'Small',
  M: 'Medium',
  L: 'Large',
  XL: 'Extra large',
  XXL: '2X large',
  '3XL': '3X large',
  'FREE SIZE': 'One size',
};
const BRA_CUPS = ['A', 'B', 'C', 'D', 'DD'];
const BRA_BANDS = rangeOf(30, 40, 2);

/** `12 x 8 x 4 in` → `12×8×4 in` (2–3 numbers, optional unit). */
const dimensions = (raw: string) => {
  const m = /^(.+?)\s*(mm|cm|m|in|inch|inches|ft|feet|")?$/i.exec(clean(raw));
  if (!m) return null;
  const parts = m[1].split(/\s*[x×*]\s*/i);
  if (parts.length < 2 || parts.length > 3) return null;
  if (!parts.every((p) => /^\d+(?:\.\d+)?$/.test(p) && Number(p) > 0)) return null;
  const unit = m[2]?.toLowerCase();
  const nice = !unit ? '' : ['in', 'inch', 'inches', '"'].includes(unit) ? ' in' : ['ft', 'feet'].includes(unit) ? ' ft' : ` ${unit}`;
  const text = `${parts.map(num).join('×')}${nice}`;
  return text.length <= MAX_OPTION_VALUE_LENGTH ? text : null;
};

export const OPTION_SCHEMES: Record<OptionSchemeId, OptionScheme> = {
  none: {
    id: 'none',
    name: 'No size',
    label: null,
    hint: 'One stock count per colour. Shoppers pick colour and quantity only.',
    values: [],
    customPlaceholder: '',
    parseCustom: () => null,
  },
  // ---- clothing ----
  letter: {
    id: 'letter',
    name: 'Letter sizes (S–XXL)',
    label: 'Size',
    hint: 'XS to 3XL, or Free size for one-size items.',
    values: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free size'],
    customPlaceholder: 'e.g. 4XL',
    parseCustom: (raw) => {
      const v = freeText(raw);
      if (!v) return null;
      return v.toLowerCase() === 'free size' ? 'Free size' : v.toUpperCase();
    },
    valueHint: (v) => LETTER_NAMES[v.toUpperCase()] ?? 'Your size',
  },
  chest: {
    id: 'chest',
    name: 'Chest / bust (inches)',
    label: 'Chest size',
    hint: 'Chest or bust in inches — shirts, kurtas, jackets.',
    values: rangeOf(34, 48, 2),
    customPlaceholder: 'e.g. 35',
    parseCustom: intIn(20, 70),
    valueHint: (v) => `${v}" chest`,
  },
  dress: {
    id: 'dress',
    name: 'Dress size (UK 6–20)',
    label: 'UK dress size',
    hint: 'UK dress sizes; the EU equivalent is shown for reference.',
    values: rangeOf(6, 20, 2),
    customPlaceholder: 'e.g. 7',
    parseCustom: intIn(2, 32),
    valueHint: (v) => `EU ${Number(v) + 28}`,
  },
  waist: {
    id: 'waist',
    name: 'Waist (inches)',
    label: 'Waist size',
    hint: 'Waist in inches — for trousers, jeans and shalwars.',
    values: rangeOf(28, 40, 2),
    customPlaceholder: 'e.g. 42',
    parseCustom: intIn(20, 60),
    valueHint: (v) => `${v}" waist`,
  },
  'waist-length': {
    id: 'waist-length',
    name: 'Waist × length',
    label: 'Waist × length',
    hint: 'Waist and inseam in inches, e.g. 32×30 for jeans.',
    values: ['28×30', '30×30', '30×32', '32×30', '32×32', '34×30', '34×32', '36×32'],
    customPlaceholder: 'e.g. 33×31',
    parseCustom: (raw) => {
      const m = /^(\d{2})\s*[x×*]\s*(\d{2})$/i.exec(clean(raw));
      if (!m) return null;
      const w = Number(m[1]);
      const l = Number(m[2]);
      return w >= 20 && w <= 60 && l >= 20 && l <= 40 ? `${w}×${l}` : null;
    },
    valueHint: () => 'W × L',
  },
  fabric: {
    id: 'fabric',
    name: 'Unstitched fabric',
    label: 'Fabric',
    hint: '2-piece / 3-piece suit, or a length in metres or yards.',
    values: ['2-piece suit', '3-piece suit', '2.5 m', '3 m', '4 m', '5 m'],
    customPlaceholder: 'e.g. 3.5 m or 4 yd',
    parseCustom: (raw) => {
      const v = clean(raw);
      const piece = /^([23])[\s-]*piece(?:\s*suit)?$/i.exec(v);
      if (piece) return `${piece[1]}-piece suit`;
      const len = /^(\d{1,3}(?:\.\d{1,2})?)\s*(m|meter|meters|metre|metres|yd|yds|yard|yards)$/i.exec(v);
      if (!len) return null;
      const n = Number(len[1]);
      if (n <= 0 || n > 100) return null;
      return `${num(len[1])} ${/^y/i.test(len[2]) ? 'yd' : 'm'}`;
    },
    valueHint: (v) => (/piece/.test(v) ? 'Suit' : 'Length'),
  },
  bra: {
    id: 'bra',
    name: 'Bra size (band + cup)',
    label: 'Bra size',
    hint: 'Band 30–40 with cups A–DD.',
    values: BRA_BANDS.flatMap((band) => BRA_CUPS.map((cup) => `${band}${cup}`)),
    customPlaceholder: 'e.g. 42C',
    parseCustom: (raw) => {
      const m = /^([2-5]\d)\s*(AA|A|B|C|D|DD|DDD|E|F|G|H)$/i.exec(clean(raw));
      if (!m) return null;
      const band = Number(m[1]);
      return band >= 26 && band <= 60 ? `${band}${m[2].toUpperCase()}` : null;
    },
    valueHint: () => 'Band · cup',
  },
  free: {
    id: 'free',
    name: 'Free size / one size',
    label: 'Size',
    hint: 'One size fits all.',
    values: ['Free size'],
    customPlaceholder: '',
    parseCustom: () => null,
    valueHint: () => 'One size',
  },
  // ---- kids ----
  'kids-age': {
    id: 'kids-age',
    name: 'Kids by age',
    label: 'Age',
    hint: 'Months (M) up to 3 years, then years (Y): 0-3M … 13-14Y.',
    values: [
      '0-3M', '3-6M', '6-12M',
      ...rangeOf(1, 13).map((y) => `${y}-${Number(y) + 1}Y`),
    ],
    customPlaceholder: 'e.g. 18-24M',
    parseCustom: (raw) => {
      const m = /^(\d{1,2})\s*[-–]\s*(\d{1,2})\s*([my])$/i.exec(clean(raw));
      if (!m) return null;
      const from = Number(m[1]);
      const to = Number(m[2]);
      const unit = m[3].toUpperCase();
      const max = unit === 'M' ? 36 : 18;
      return from < to && to <= max ? `${from}-${to}${unit}` : null;
    },
    valueHint: (v) => (v.endsWith('M') ? 'Months' : 'Years'),
  },
  // ---- footwear ----
  shoe: {
    id: 'shoe',
    name: 'Shoes EU/UK',
    label: 'Size',
    hint: 'EU 36–46 with the UK equivalent, the way Bata and Service label them.',
    values: ['36/2', '37/3', '38/4', '39/5', '40/6', '41/7', '42/8', '43/9', '44/10', '45/11', '46/12'],
    customPlaceholder: 'e.g. 35/1',
    parseCustom: shoePair,
    valueHint: (v, compact) => {
      const [eu, uk] = v.split('/');
      if (!uk) return v;
      return compact ? 'EU / UK' : `EU ${eu} · UK ${uk}`;
    },
  },
  'shoe-kids': {
    id: 'shoe-kids',
    name: 'Kids shoes EU/UK',
    label: 'Size',
    hint: 'Kids EU/UK pairs — toddler 8 up to junior 3.',
    values: ['26/8', '27/9', '28/10', '29/11', '30/12', '31/13', '33/1', '34/2', '35/3'],
    customPlaceholder: 'e.g. 25/7',
    parseCustom: shoePair,
    valueHint: (v, compact) => {
      const [eu, uk] = v.split('/');
      if (!uk) return v;
      return compact ? 'EU / UK' : `EU ${eu} · UK ${uk}`;
    },
  },
  // ---- jewelry ----
  ring: {
    id: 'ring',
    name: 'Ring sizes (Pakistani)',
    label: 'Ring size',
    hint: 'Pakistani/Indian numbered ring sizes, or Adjustable.',
    values: [...RING_SIZES, 'Adjustable'],
    customPlaceholder: 'e.g. 30',
    parseCustom: (raw) => (isAdjustable(raw) ? 'Adjustable' : intIn(1, 35)(raw)),
    valueHint: (v) =>
      v === 'Adjustable' ? 'Fits most' : `Ø ${((Number(v) + 40) / Math.PI).toFixed(1)} mm`,
  },
  bangle: {
    id: 'bangle',
    name: 'Bangle sizes',
    label: 'Bangle size',
    hint: 'Pakistani bangle sizes (2.4 is small, 2.10 is large), or Adjustable.',
    values: ['2.4', '2.6', '2.8', '2.10', 'Adjustable'],
    customPlaceholder: 'e.g. 2.12',
    parseCustom: (raw) => {
      if (isAdjustable(raw)) return 'Adjustable';
      const v = clean(raw);
      return /^2\.(?:[0-9]|1[0-6])$/.test(v) ? v : null;
    },
    valueHint: (v) => (v === 'Adjustable' ? 'Fits most' : 'Bangle'),
  },
  // ---- beauty ----
  volume: {
    id: 'volume',
    name: 'Volume (ml)',
    label: 'Volume',
    hint: 'Bottle sizes shoppers can choose between.',
    values: ['30ml', '50ml', '100ml'],
    customPlaceholder: 'e.g. 15ml',
    parseCustom: (raw) => {
      const m = /^(\d{1,4}(?:\.\d)?)\s*(?:ml)?$/i.exec(clean(raw));
      if (!m) return null;
      const n = Number(m[1]);
      return n > 0 && n <= 5000 ? `${m[1]}ml` : null;
    },
    valueHint: () => 'Bottle',
  },
  // ---- grocery ----
  weight: {
    id: 'weight',
    name: 'Weight (g / kg)',
    label: 'Weight',
    hint: 'Grams or kilograms, e.g. 250g or 1kg.',
    values: ['100g', '250g', '500g', '1kg', '2kg', '5kg'],
    customPlaceholder: 'e.g. 750g or 10kg',
    parseCustom: (raw) => {
      const v = clean(raw).toLowerCase();
      const m = /^(\d{1,5}(?:\.\d{1,2})?)\s*(g|gm|gms|gram|grams|kg|kgs)$/.exec(v);
      if (!m) return null;
      const n = Number(m[1]);
      return n > 0 && n <= 100000 ? `${num(m[1])}${m[2].startsWith('k') ? 'kg' : 'g'}` : null;
    },
    valueHint: (v) => (v.endsWith('kg') ? 'Kilograms' : 'Grams'),
  },
  pack: {
    id: 'pack',
    name: 'Pack count',
    label: 'Pack size',
    hint: 'How many pieces come in the pack — 2, 3, 6, 12 or a dozen.',
    values: ['2 pcs', '3 pcs', '6 pcs', '12 pcs', 'Dozen'],
    customPlaceholder: 'e.g. 4 or Pack of 24',
    parseCustom: (raw) => {
      const v = clean(raw).toLowerCase();
      if (v === 'dozen') return 'Dozen';
      const m = /^(?:pack of\s*)?(\d{1,3})(?:\s*(?:pcs|pc|pieces|piece))?$/.exec(v);
      return m && Number(m[1]) >= 1 ? `${Number(m[1])} pcs` : null;
    },
    valueHint: (v) => (v === 'Dozen' ? '12 pieces' : 'Pieces'),
  },
  // ---- home ----
  dimensions: {
    id: 'dimensions',
    name: 'Dimensions (L×W×H)',
    label: 'Dimensions',
    hint: 'Type each size yourself, e.g. 120×60×75 cm. Add as many as you sell.',
    values: [],
    customPlaceholder: 'e.g. 120×60×75 cm',
    parseCustom: dimensions,
    valueHint: () => 'L × W × H',
  },
  bed: {
    id: 'bed',
    name: 'Bed size',
    label: 'Bed size',
    hint: 'Single, double, queen or king.',
    values: ['Single', 'Double', 'Queen', 'King'],
    customPlaceholder: 'e.g. Super king',
    parseCustom: freeText,
    valueHint: () => 'Mattress',
  },
  // ---- tech ----
  storage: {
    id: 'storage',
    name: 'Storage (GB / TB)',
    label: 'Storage',
    hint: '32GB up to 1TB.',
    values: ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'],
    customPlaceholder: 'e.g. 2TB',
    parseCustom: (raw) => {
      const m = /^(\d{1,4})\s*(MB|GB|TB)$/i.exec(clean(raw));
      return m && Number(m[1]) > 0 ? `${Number(m[1])}${m[2].toUpperCase()}` : null;
    },
    valueHint: () => 'Storage',
  },
  ram: {
    id: 'ram',
    name: 'RAM (GB)',
    label: 'RAM',
    hint: '4GB to 32GB of memory.',
    values: ['4GB', '6GB', '8GB', '12GB', '16GB', '32GB'],
    customPlaceholder: 'e.g. 24GB',
    parseCustom: (raw) => {
      const m = /^(\d{1,3})\s*(?:GB)?$/i.exec(clean(raw));
      return m && Number(m[1]) > 0 && Number(m[1]) <= 512 ? `${Number(m[1])}GB` : null;
    },
    valueHint: () => 'Memory',
  },
  screen: {
    id: 'screen',
    name: 'Screen size (inches)',
    label: 'Screen size',
    hint: 'Diagonal in inches — phones, laptops, TVs.',
    values: ['6"', '6.5"', '10"', '13"', '14"', '15.6"', '24"', '32"', '43"', '55"'],
    customPlaceholder: 'e.g. 27',
    parseCustom: (raw) => {
      const m = /^(\d{1,3}(?:\.\d{1,2})?)\s*(?:"|in|inch|inches)?$/i.exec(clean(raw));
      const n = m ? Number(m[1]) : 0;
      return m && n >= 1 && n <= 120 ? `${num(m[1])}"` : null;
    },
    valueHint: () => 'Diagonal',
  },
  strap: {
    id: 'strap',
    name: 'Watch strap (mm)',
    label: 'Strap width',
    hint: 'Strap width in millimetres.',
    values: ['16mm', '18mm', '20mm', '22mm', '24mm'],
    customPlaceholder: 'e.g. 26',
    parseCustom: (raw) => {
      const m = /^(\d{1,2})\s*(?:mm)?$/i.exec(clean(raw));
      return m && Number(m[1]) >= 6 && Number(m[1]) <= 40 ? `${Number(m[1])}mm` : null;
    },
    valueHint: () => 'Lug width',
  },
  // ---- other ----
  custom: {
    id: 'custom',
    name: 'Custom (your own)',
    label: 'Option',
    hint: 'Name your own option and type its values, e.g. “Length (inches)”: 12, 14, 16.',
    values: [],
    customPlaceholder: 'e.g. 12 or Pack of 3',
    parseCustom: anyText,
    valueHint: () => 'Custom',
  },
};

/** How the size-type picker groups schemes (so the list isn't overwhelming). */
export const OPTION_GROUPS: { id: OptionGroupId; name: string; schemes: OptionSchemeId[] }[] = [
  { id: 'clothing', name: 'Clothing', schemes: ['letter', 'chest', 'dress', 'waist', 'waist-length', 'fabric', 'bra', 'free'] },
  { id: 'kids', name: 'Kids', schemes: ['kids-age'] },
  { id: 'footwear', name: 'Footwear', schemes: ['shoe', 'shoe-kids'] },
  { id: 'jewelry', name: 'Jewelry', schemes: ['ring', 'bangle'] },
  { id: 'beauty', name: 'Beauty', schemes: ['volume'] },
  { id: 'grocery', name: 'Grocery', schemes: ['weight', 'pack'] },
  { id: 'home', name: 'Home', schemes: ['dimensions', 'bed'] },
  { id: 'tech', name: 'Tech', schemes: ['storage', 'ram', 'screen', 'strap'] },
  { id: 'other', name: 'Other', schemes: ['custom'] },
];

/**
 * Subtle per-category hint ONLY — never preselected or enforced. Keyed by
 * category slug (see categories.service SEED_CATEGORIES).
 */
export const CATEGORY_SUGGESTED_SCHEME: Record<string, OptionSchemeId> = {
  clothing: 'letter',
  shoes: 'shoe',
  jewelry: 'ring',
  perfumes: 'volume',
  furniture: 'dimensions',
  audio: 'storage',
};

export function suggestedScheme(slug: string | null | undefined): OptionSchemeId | null {
  return (slug && CATEGORY_SUGGESTED_SCHEME[slug]) || null;
}

export function isOptionSchemeId(value: unknown): value is OptionSchemeId {
  return (
    typeof value === 'string' &&
    (OPTION_SCHEME_IDS as readonly string[]).includes(value)
  );
}

/** Storefront label for a product's option, or null when it has none. */
export function optionLabelFor(
  scheme: OptionSchemeId,
  customLabel?: string | null,
): string | null {
  if (scheme === 'custom') return customLabel?.trim() || 'Option';
  return OPTION_SCHEMES[scheme].label;
}

/**
 * Canonical form of a value for a scheme: preset values match
 * case-insensitively; anything else must pass the scheme's custom parser.
 * Returns null when the value does not fit.
 */
export function normalizeOptionValue(
  scheme: OptionSchemeId,
  raw: unknown,
): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const value = clean(String(raw));
  if (!value) return null;
  if (scheme === 'none') return value === NO_OPTION_VALUE ? NO_OPTION_VALUE : null;
  if (value.toLowerCase() === NO_OPTION_VALUE.toLowerCase()) return null;
  const def = OPTION_SCHEMES[scheme];
  const preset = def.values.find((v) => v.toLowerCase() === value.toLowerCase());
  if (preset) return preset;
  return def.parseCustom(value);
}

/**
 * Best guess for products saved before schemes existed (no `optionScheme`
 * field): inferred from the values already stored on the size rows.
 */
export function inferOptionScheme(values: string[]): OptionSchemeId {
  const list = values.map((v) => String(v));
  if (!list.length) return 'letter';
  if (list.every((v) => v === NO_OPTION_VALUE)) return 'none';
  const order: OptionSchemeId[] = [
    'letter',
    'shoe',
    'shoe-kids',
    'waist',
    'volume',
    'bangle',
    'ring',
  ];
  for (const id of order) {
    const preset = OPTION_SCHEMES[id].values.map((v) => v.toLowerCase());
    if (list.every((v) => preset.includes(v.toLowerCase()))) return id;
  }
  for (const id of order) {
    if (list.every((v) => normalizeOptionValue(id, v) !== null)) return id;
  }
  return 'custom';
}

/** Effective scheme of a stored product (older products have none saved). */
export function effectiveOptionScheme(product: {
  optionScheme?: string | null;
  colorVariants?: { sizes?: { size: string }[] }[];
}): OptionSchemeId {
  if (isOptionSchemeId(product.optionScheme)) return product.optionScheme;
  return inferOptionScheme(
    (product.colorVariants ?? []).flatMap((v) => (v.sizes ?? []).map((s) => s.size)),
  );
}

/** True for the placeholder row of products without options. */
export function isNoOptionValue(value: string | null | undefined) {
  return value === NO_OPTION_VALUE;
}

export type OptionRowInput = { _id?: string; size: unknown; stock: unknown };
export type OptionRowResult = { _id?: string; size: string; stock: number };

/**
 * Validates one colour's option rows against a scheme. Throws an Error with a
 * partner-friendly message; callers wrap it in a 400.
 */
const asText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

export function validateOptionRows(
  scheme: OptionSchemeId,
  rows: OptionRowInput[] | undefined,
  label: string,
): OptionRowResult[] {
  const list = rows ?? [];
  const stockOf = (row: OptionRowInput, name: string) => {
    const stock = Math.floor(Number(row.stock));
    if (!Number.isFinite(stock) || stock < 0) {
      throw new Error(`Invalid stock for ${label} ${name}`.trim());
    }
    return stock;
  };

  if (scheme === 'none') {
    if (list.length !== 1) {
      throw new Error(`Products without sizes need exactly one stock count for ${label}`);
    }
    const value = normalizeOptionValue('none', list[0].size ?? NO_OPTION_VALUE);
    if (value !== NO_OPTION_VALUE) {
      throw new Error(`"${asText(list[0].size)}" is not allowed when ${label} has no sizes`);
    }
    return [{ _id: list[0]._id, size: NO_OPTION_VALUE, stock: stockOf(list[0], '') }];
  }

  const def = OPTION_SCHEMES[scheme];
  const noun = (optionLabelFor(scheme) ?? 'option').toLowerCase();
  if (!list.length) throw new Error(`Select at least one ${noun} for ${label}`);
  if (list.length > MAX_OPTION_VALUES) {
    throw new Error(`Maximum ${MAX_OPTION_VALUES} ${noun}s for ${label}`);
  }
  const seen = new Set<string>();
  return list.map((row) => {
    const value = normalizeOptionValue(scheme, row.size);
    if (!value) {
      const allowed = def.values.length ? ` Allowed: ${def.values.join(', ')}` : '';
      throw new Error(
        `"${asText(row.size)}" is not a valid ${noun} for ${def.name}.${allowed}`,
      );
    }
    const key = value.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate ${noun} ${value} in ${label}`);
    seen.add(key);
    return { _id: row._id, size: value, stock: stockOf(row, value) };
  });
}
