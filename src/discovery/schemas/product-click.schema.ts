import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ProductClickDocument = HydratedDocument<ProductClick>;

/**
 * One row per (product, visitor IP hash). Unique index enforces
 * "same IP counts at most once" for public click tracking.
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'product_clicks' })
export class ProductClick {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  /** Salted hash of the client IP — never store raw IPs. */
  @Prop({ required: true, trim: true })
  ipHash: string;
}

export const ProductClickSchema = SchemaFactory.createForClass(ProductClick);
ProductClickSchema.index({ productId: 1, ipHash: 1 }, { unique: true });
