import type { Types } from 'mongoose';

type SizeLike = { _id: Types.ObjectId | string; size: string; stock: number };
type ColorLike = {
  _id: Types.ObjectId | string;
  color: string | null;
  hex?: string | null;
  images: string[];
  price: number;
  discountType: string;
  discountValue: number;
  sellingPrice: number;
  costPrice: number;
  sizes: SizeLike[];
};

/**
 * Finds a purchasable variant by its id (the `_id` of a size row inside a
 * color variant).
 */
export function findVariant<C extends ColorLike>(
  colorVariants: C[] | undefined,
  variantId: string,
): { colorVariant: C; size: C['sizes'][number]; colorIndex: number } | null {
  for (const [colorIndex, colorVariant] of (colorVariants ?? []).entries()) {
    const size = colorVariant.sizes.find((s) => String(s._id) === variantId);
    if (size) return { colorVariant, size, colorIndex };
  }
  return null;
}
