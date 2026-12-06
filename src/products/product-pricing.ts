import { BadRequestException } from '@nestjs/common';
import { DiscountType, StockStatus } from './schemas/product.schema.js';

/** Units at or below this (and above 0) are treated as low stock. */
export const LOW_STOCK_THRESHOLD = 5;

export function stockStatusFromTotal(totalStock: number): StockStatus {
  if (totalStock <= 0) return StockStatus.SOLD_OUT;
  if (totalStock <= LOW_STOCK_THRESHOLD) return StockStatus.LOW_STOCK;
  return StockStatus.IN_STOCK;
}

export function isDiscountActive(
  discountType: DiscountType | string | undefined,
  discountEndsAt: Date | string | null | undefined,
  now: Date = new Date(),
) {
  if (!discountType || discountType === DiscountType.NONE) return false;
  // Legacy / open-ended discounts (no end date) stay active until cleared.
  if (!discountEndsAt) return true;
  const ends = discountEndsAt instanceof Date ? discountEndsAt : new Date(discountEndsAt);
  if (Number.isNaN(ends.getTime())) return false;
  return ends.getTime() > now.getTime();
}

export function computeSellingPrice(
  price: number,
  discountType: DiscountType,
  discountValue: number,
  discountEndsAt?: Date | string | null,
  now: Date = new Date(),
) {
  if (!isDiscountActive(discountType, discountEndsAt ?? null, now)) {
    return Math.round(price);
  }
  if (discountType === DiscountType.PERCENT) {
    if (discountValue > 100) {
      throw new BadRequestException('Percent discount cannot exceed 100');
    }
    return Math.max(0, Math.round(price - (price * discountValue) / 100));
  }
  if (discountType === DiscountType.FLAT) {
    if (discountValue > price) {
      throw new BadRequestException('Flat discount cannot exceed price');
    }
    return Math.max(0, Math.round(price - discountValue));
  }
  return Math.round(price);
}

type VariantLike = {
  price?: number;
  sellingPrice: number;
  discountType?: DiscountType | string;
  discountEndsAt?: Date | string | null;
  sizes: { stock: number }[];
};

/** Effective customer price for a variant, respecting discountEndsAt. */
export function effectiveSellingPrice(
  variant: {
    price?: number;
    sellingPrice: number;
    discountType?: DiscountType | string;
    discountValue?: number;
    discountEndsAt?: Date | string | null;
  },
  now: Date = new Date(),
) {
  const list = variant.price ?? variant.sellingPrice;
  if (
    !isDiscountActive(
      variant.discountType ?? DiscountType.NONE,
      variant.discountEndsAt ?? null,
      now,
    )
  ) {
    return Math.round(list);
  }
  return Math.round(variant.sellingPrice);
}

/** Listing-card summary derived from color variants. */
export function deriveProductSummary(variants: VariantLike[], now: Date = new Date()) {
  const prices = variants.map((v) => effectiveSellingPrice(v, now));
  const totalStock = variants.reduce(
    (sum, v) => sum + v.sizes.reduce((s, row) => s + (row.stock ?? 0), 0),
    0,
  );
  return {
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    totalStock,
    stockStatus: stockStatusFromTotal(totalStock),
    hasDiscount: variants.some((v) => {
      const list = v.price ?? v.sellingPrice;
      return (
        isDiscountActive(
          v.discountType ?? DiscountType.NONE,
          v.discountEndsAt ?? null,
          now,
        ) && effectiveSellingPrice(v, now) < list
      );
    }),
  };
}

function parseDiscountEndsAt(
  value: Date | string | null | undefined,
): Date | null {
  if (value == null || value === '') return null;
  const ends = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(ends.getTime())) return null;
  return ends;
}

/** Earliest active discount end among variants, or null. */
export function earliestDiscountEndsAt(
  variants: {
    discountType?: DiscountType | string;
    discountEndsAt?: Date | string | null;
  }[],
  now: Date = new Date(),
): Date | null {
  let soonest: Date | null = null;
  for (const v of variants) {
    if (!isDiscountActive(v.discountType ?? DiscountType.NONE, v.discountEndsAt ?? null, now)) {
      continue;
    }
    // Open-ended / legacy discounts have no end date — skip for countdown.
    const ends = parseDiscountEndsAt(v.discountEndsAt);
    if (!ends) continue;
    if (!soonest || ends.getTime() < soonest.getTime()) soonest = ends;
  }
  return soonest;
}
