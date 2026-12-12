import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  MAX_OPTION_LABEL_LENGTH,
  MAX_OPTION_VALUE_LENGTH,
  OPTION_SCHEME_IDS,
  type OptionSchemeId,
} from '../option-schemes.js';

export type ProductDocument = HydratedDocument<Product>;

export enum DiscountType {
  NONE = 'none',
  PERCENT = 'percent',
  FLAT = 'flat',
}

/** Persisted inventory health — kept in sync when stock changes. */
export enum StockStatus {
  IN_STOCK = 'in_stock',
  LOW_STOCK = 'low_stock',
  SOLD_OUT = 'sold_out',
}

/**
 * One purchasable option (size, ring size, volume, …) inside a color. Its
 * `_id` IS the variant id that carts and orders reference. Products without
 * options keep a single row whose value is NO_OPTION_VALUE ("Standard").
 * Valid values depend on the product's `optionScheme` (see option-schemes.ts).
 */
@Schema({ _id: true })
export class VariantSize {
  _id: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: MAX_OPTION_VALUE_LENGTH,
  })
  size: string;

  @Prop({ required: true, min: 0, default: 0 })
  stock: number;
}

export const VariantSizeSchema = SchemaFactory.createForClass(VariantSize);

/**
 * A color option of a product with its own images, pricing and sizes.
 * Products without colors have a single default variant (color = null).
 */
@Schema({ _id: true })
export class ColorVariant {
  _id: Types.ObjectId;

  @Prop({ type: String, default: null, trim: true })
  color: string | null;

  @Prop({ type: String, default: null, trim: true })
  hex: string | null;

  @Prop({ type: [String], default: [] })
  images: string[];

  /** Customer-facing list price before discount. */
  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ type: String, enum: DiscountType, default: DiscountType.NONE })
  discountType: DiscountType;

  @Prop({ min: 0, default: 0 })
  discountValue: number;

  /**
   * When the discount offer ends. Optional — null means open-ended until cleared.
   * Cleared by the expiry cron once past.
   */
  @Prop({ type: Date, default: null, index: true })
  discountEndsAt: Date | null;

  /** Derived: final customer price after discount (kept in sync on save). */
  @Prop({ required: true, min: 0 })
  sellingPrice: number;

  /** Partner-only cost price for profit. Never exposed publicly. */
  @Prop({ required: true, min: 0 })
  costPrice: number;

  @Prop({ type: [VariantSizeSchema], default: [] })
  sizes: Types.DocumentArray<VariantSize>;
}

export const ColorVariantSchema = SchemaFactory.createForClass(ColorVariant);

@Schema({ timestamps: true, collection: 'products' })
export class Product {
  @Prop({ type: Types.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Partner', required: true, index: true })
  partnerId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  /** Optional free text; empty string when the partner left it blank. */
  @Prop({ type: String, trim: true, default: '' })
  description: string;

  /**
   * Category slug of this product (e.g. "shoes"). Null on products created
   * before per-product categories — the business category is used instead.
   */
  @Prop({ type: String, default: null, trim: true, lowercase: true })
  category: string | null;

  /**
   * Which option list the size rows use (letter, shoe, ring, volume, none, …).
   * Null on older products — inferred from the stored size values.
   */
  @Prop({ type: String, enum: [...OPTION_SCHEME_IDS, null], default: null })
  optionScheme: OptionSchemeId | null;

  /** Storefront label for the "custom" scheme (e.g. "Storage"). */
  @Prop({
    type: String,
    default: null,
    trim: true,
    maxlength: MAX_OPTION_LABEL_LENGTH,
  })
  optionLabel: string | null;

  /** Source of truth for images, price and stock. */
  @Prop({ type: [ColorVariantSchema], default: [] })
  colorVariants: Types.DocumentArray<ColorVariant>;

  /** Derived (for listing sort/filter): lowest selling price across colors. */
  @Prop({ min: 0, default: 0, index: true })
  minPrice: number;

  /** Derived: highest selling price across colors. */
  @Prop({ min: 0, default: 0 })
  maxPrice: number;

  /** Derived: total stock across all colors and sizes. */
  @Prop({ min: 0, default: 0 })
  totalStock: number;

  /** Derived from totalStock; updated on catalog edits and purchases. */
  @Prop({
    type: String,
    enum: StockStatus,
    default: StockStatus.SOLD_OUT,
    index: true,
  })
  stockStatus: StockStatus;

  /** True when any color variant has sellingPrice < list price. */
  @Prop({ default: false, index: true })
  hasDiscount: boolean;

  @Prop({ default: false, index: true })
  isDeleted: boolean;

  /**
   * Public interest signal: product detail opens + successful quick-adds.
   * Incremented atomically; shown to partners and used in shopping feed.
   */
  @Prop({ min: 0, default: 0, index: true })
  clickCount: number;
}

export const ProductSchema = SchemaFactory.createForClass(Product);
ProductSchema.index({ businessId: 1, isDeleted: 1, createdAt: -1 });
ProductSchema.index({ businessId: 1, isDeleted: 1, stockStatus: 1 });
ProductSchema.index({ businessId: 1, isDeleted: 1, hasDiscount: 1 });
ProductSchema.index({ isDeleted: 1, hasDiscount: 1, createdAt: -1 });
ProductSchema.index({ isDeleted: 1, clickCount: -1, createdAt: -1 });
