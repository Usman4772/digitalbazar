/**
 * Category-aware product options ("variant schemes").
 *
 * Single source of truth for which option list a product uses (letter sizes,
 * shoe sizes, ring sizes, perfume volume, …), what the option is called on the
 * storefront, and which values are valid. The frontend keeps an identical copy
 * in `app/lib/option-schemes.ts` — keep the two in sync.
 *
 * Storage: every color variant keeps its `sizes[]` rows (one row = one
 * purchasable variant id with its own stock). A product WITHOUT options has
 * exactly one row per color whose value is NO_OPTION_VALUE, so carts/orders
 * keep working unchanged.
 */

export const OPTION_SCHEME_IDS = [
  'none',
  'letter',
  'waist',
  'shoe',
  'shoe-kids',
  'ring',
  'bangle',
  'volume',
  'custom',
] as const;

export type OptionSchemeId = (typeof OPTION_SCHEME_IDS)[number];

/** Row value used by products that have no size/option (colour + quantity only). */
export const NO_OPTION_VALUE = 'Standard';

export const MAX_OPTION_VALUES = 30;
export const MAX_OPTION_VALUE_LENGTH = 20;
export const MAX_OPTION_LABEL_LENGTH = 20;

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
  letter: {
    id: 'letter',
    name: 'Letter sizes',
    label: 'Size',
    hint: 'S to XXL, or Free size for one-size items.',
    values: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free size'],
    customPlaceholder: 'e.g. 3XL',
    parseCustom: (raw) => {
      const v = freeText(raw);
      if (!v) return null;
      return v.toLowerCase() === 'free size' ? 'Free size' : v.toUpperCase();
    },
  },
  waist: {
    id: 'waist',
    name: 'Waist (inches)',
    label: 'Waist size',
    hint: 'Waist in inches — for trousers, jeans and shalwars.',
    values: ['28', '30', '32', '34', '36', '38', '40'],
    customPlaceholder: 'e.g. 42',
    parseCustom: intIn(20, 60),
  },
  shoe: {
    id: 'shoe',
    name: 'Shoe sizes (EU/UK)',
    label: 'Size',
    hint: 'EU/UK pairs, the way Bata and Service label them.',
    values: ['39/5', '40/6', '41/7', '42/8', '43/9', '44/10', '45/11', '46/12'],
    customPlaceholder: 'e.g. 38/4',
    parseCustom: shoePair,
  },
  'shoe-kids': {
    id: 'shoe-kids',
    name: 'Kids shoe sizes (EU/UK)',
    label: 'Size',
    hint: 'Kids EU/UK pairs — toddler 8 up to junior 3.',
    values: ['26/8', '27/9', '28/10', '29/11', '30/12', '31/13', '33/1', '34/2', '35/3'],
    customPlaceholder: 'e.g. 25/7',
    parseCustom: shoePair,
  },
  ring: {
    id: 'ring',
    name: 'Ring sizes (Pakistani)',
    label: 'Ring size',
    hint: 'Pakistani/Indian numbered ring sizes, or Adjustable.',
    values: [...RING_SIZES, 'Adjustable'],
    customPlaceholder: 'e.g. 30',
    parseCustom: (raw) => (isAdjustable(raw) ? 'Adjustable' : intIn(1, 35)(raw)),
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
  },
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
  },
  custom: {
    id: 'custom',
    name: 'Custom options',
    label: 'Option',
    hint: 'Your own option list, e.g. storage (64GB, 128GB) or pack size.',
    values: [],
    customPlaceholder: 'e.g. 128GB',
    parseCustom: freeText,
  },
};

export type CategoryOptionRule = {
  /** Scheme preselected for a new product in this category. */
  defaultScheme: OptionSchemeId;
  /** Schemes the partner may switch to (always includes none + custom). */
  schemes: readonly OptionSchemeId[];
};

const DEFAULT_RULE: CategoryOptionRule = {
  defaultScheme: 'none',
  schemes: ['none', 'custom'],
};

/** Keyed by category slug (see categories.service SEED_CATEGORIES). */
export const CATEGORY_OPTION_RULES: Record<string, CategoryOptionRule> = {
  clothing: { defaultScheme: 'letter', schemes: ['letter', 'waist', 'none', 'custom'] },
  shoes: { defaultScheme: 'shoe', schemes: ['shoe', 'shoe-kids', 'none', 'custom'] },
  jewelry: { defaultScheme: 'none', schemes: ['none', 'ring', 'bangle', 'custom'] },
  accessories: { defaultScheme: 'none', schemes: ['none', 'ring', 'bangle', 'custom'] },
  perfumes: { defaultScheme: 'none', schemes: ['none', 'volume', 'custom'] },
  handbags: DEFAULT_RULE,
  gifts: DEFAULT_RULE,
  furniture: DEFAULT_RULE,
  audio: DEFAULT_RULE,
};

export function isOptionSchemeId(value: unknown): value is OptionSchemeId {
  return (
    typeof value === 'string' &&
    (OPTION_SCHEME_IDS as readonly string[]).includes(value)
  );
}

export function categoryRule(slug: string | null | undefined): CategoryOptionRule {
  if (!slug) return { defaultScheme: 'letter', schemes: OPTION_SCHEME_IDS };
  return CATEGORY_OPTION_RULES[slug] ?? { defaultScheme: 'none', schemes: OPTION_SCHEME_IDS };
}

export function isSchemeAllowed(
  scheme: OptionSchemeId,
  categorySlug: string | null | undefined,
) {
  return categoryRule(categorySlug).schemes.includes(scheme);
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
