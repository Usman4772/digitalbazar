import { Types } from 'mongoose';
import {
  earliestDiscountEndsAt,
  effectiveSellingPrice,
  isDiscountActive,
} from '../products/product-pricing.js';
import { DiscountType } from '../products/schemas/product.schema.js';
import {
  effectiveOptionScheme as effectiveScheme,
  optionLabelFor,
  type OptionSchemeId,
} from '../products/option-schemes.js';

function toIsoOrNull(value: Date | string | null | undefined) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export type PublicLocation = {
  lat: number;
  lng: number;
};

export type PublicBusinessCard = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string;
  city: string;
  description?: string;
  category?: { id: string; name: string; slug: string } | null;
  whatsappPhone?: string;
  coverUrl?: string;
  timing?: string;
  socialLinks?: Record<string, string>;
  returnPolicy?: string;
  deliveryAreas?: string[];
  estimatedDelivery?: string;
  address?: string;
  location?: PublicLocation;
  productCount?: number;
  deliveryFee?: number;
};

type RawSize = { _id: Types.ObjectId | string; size: string; stock: number };
type RawColorVariant = {
  _id: Types.ObjectId | string;
  color: string | null;
  hex?: string | null;
  images?: string[];
  price: number;
  discountType?: string;
  discountValue?: number;
  discountEndsAt?: Date | string | null;
  sellingPrice: number;
  sizes?: RawSize[];
};

export type PublicBusinessRef = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string;
  city: string;
};

export type PublicColorSwatch = {
  id: string;
  color: string | null;
  hex: string | null;
  inStock: boolean;
};

export type PublicQuickAdd = {
  colorVariantId: string;
  variantId: string;
  color: string | null;
  size: string;
  /** Option name for the size value ("Size", "Volume", …); null = no options. */
  optionLabel: string | null;
};

export type PublicProductCard = {
  id: string;
  name: string;
  description: string;
  /** Images of the first color (cover first). */
  images: string[];
  /** List price of the cheapest color (before discount). */
  price: number;
  /** Lowest customer price across colors. */
  sellingPrice: number;
  minPrice: number;
  maxPrice: number;
  hasDiscount: boolean;
  /** ISO timestamp when the soonest active discount ends, if any. */
  discountEndsAt: string | null;
  totalStock: number;
  inStock: boolean;
  colors: PublicColorSwatch[];
  /** Set when there is exactly one in-stock option, so a card can add it directly. */
  quickAdd: PublicQuickAdd | null;
  /** Option scheme id ("letter", "shoe", "ring", "volume", "none", …). */
  optionScheme: OptionSchemeId;
  /** Storefront label for the option picker; null when the product has no options. */
  optionLabel: string | null;
  business: PublicBusinessRef;
};

function stockOf(variant: RawColorVariant) {
  return (variant.sizes ?? []).reduce((sum, row) => sum + (row.stock ?? 0), 0);
}

export function toBusinessRef(business: {
  _id: Types.ObjectId | string;
  name: string;
  slug: string;
  logoUrl: string;
  city: string;
}): PublicBusinessRef {
  return {
    id: String(business._id),
    name: business.name,
    slug: business.slug,
    logoUrl: business.logoUrl,
    city: business.city,
  };
}

export function toPublicProduct(
  product: Record<string, unknown>,
  business: {
    _id: Types.ObjectId | string;
    name: string;
    slug: string;
    logoUrl: string;
    city: string;
  },
): PublicProductCard {
  const now = new Date();
  const variants = (product.colorVariants as RawColorVariant[] | undefined) ?? [];
  const withEffective = variants.map((v) => ({
    ...v,
    effectivePrice: effectiveSellingPrice(v, now),
    activeDiscount: isDiscountActive(
      v.discountType ?? DiscountType.NONE,
      v.discountEndsAt ?? null,
      now,
    ),
  }));
  const cheapest = withEffective.reduce<(typeof withEffective)[number] | null>(
    (best, v) => (!best || v.effectivePrice < best.effectivePrice ? v : best),
    null,
  );
  const prices = withEffective.map((v) => v.effectivePrice);
  const totalStock = variants.reduce((sum, v) => sum + stockOf(v), 0);
  const options = variants.flatMap((v) =>
    (v.sizes ?? [])
      .filter((s) => s.stock > 0)
      .map((s) => ({ v, s })),
  );
  const quickAdd =
    options.length === 1 && variants.length === 1 && variants[0].sizes?.length === 1
      ? {
          colorVariantId: String(options[0].v._id),
          variantId: String(options[0].s._id),
          color: options[0].v.color ?? null,
          size: options[0].s.size,
          optionLabel: null as string | null,
        }
      : null;
  const endsAt = earliestDiscountEndsAt(variants, now);
  const optionScheme = effectiveScheme({
    optionScheme: product.optionScheme as string | null | undefined,
    colorVariants: variants,
  });
  const optionLabel = optionLabelFor(
    optionScheme,
    (product.optionLabel as string | null | undefined) ?? null,
  );

  return {
    id: String(product._id),
    name: product.name as string,
    description: (product.description as string | undefined) ?? '',
    images: variants[0]?.images ?? [],
    price: cheapest?.price ?? 0,
    sellingPrice: cheapest?.effectivePrice ?? 0,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    hasDiscount: withEffective.some(
      (v) => v.activeDiscount && v.effectivePrice < v.price,
    ),
    discountEndsAt: toIsoOrNull(endsAt),
    totalStock,
    inStock: totalStock > 0,
    colors: variants
      .filter((v) => v.color)
      .map((v) => ({
        id: String(v._id),
        color: v.color,
        hex: v.hex ?? null,
        inStock: stockOf(v) > 0,
      })),
    quickAdd: quickAdd ? { ...quickAdd, optionLabel } : null,
    optionScheme,
    optionLabel,
    business: toBusinessRef(business),
  };
}

/** Full public detail for one product (never includes cost price). */
export function toPublicProductDetail(product: Record<string, unknown>) {
  const now = new Date();
  const variants = (product.colorVariants as RawColorVariant[] | undefined) ?? [];
  return {
    colorVariants: variants.map((v) => {
      const active = isDiscountActive(
        v.discountType ?? DiscountType.NONE,
        v.discountEndsAt ?? null,
        now,
      );
      return {
        id: String(v._id),
        color: v.color ?? null,
        hex: v.hex ?? null,
        images: v.images ?? [],
        price: v.price,
        discountType: active ? (v.discountType ?? 'none') : 'none',
        discountValue: active ? (v.discountValue ?? 0) : 0,
        discountEndsAt: active ? toIsoOrNull(v.discountEndsAt) : null,
        sellingPrice: effectiveSellingPrice(v, now),
        inStock: stockOf(v) > 0,
        sizes: (v.sizes ?? []).map((s) => ({
          id: String(s._id),
          size: s.size,
          stock: s.stock,
          inStock: s.stock > 0,
        })),
      };
    }),
  };
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function parseExcludeIds(raw?: string): Types.ObjectId[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
}

/** Storefront option label of a raw product document (null = no options). */
export function productOptionLabel(product: {
  optionScheme?: string | null;
  optionLabel?: string | null;
  colorVariants?: { sizes?: { size: string }[] }[];
}): string | null {
  return optionLabelFor(effectiveScheme(product), product.optionLabel ?? null);
}
