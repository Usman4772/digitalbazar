import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BusinessDocument = HydratedDocument<Business>;

export enum BusinessStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

@Schema({ timestamps: true, collection: 'businesses' })
export class Business {
  @Prop({ type: Types.ObjectId, ref: 'Partner', required: true, index: true })
  partnerId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, trim: true, lowercase: true })
  slug: string;

  @Prop({ type: Types.ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  city: string;

  @Prop({ required: true })
  logoUrl: string;

  @Prop({ trim: true, default: '' })
  description: string;

  @Prop({
    type: String,
    enum: BusinessStatus,
    default: BusinessStatus.PENDING,
  })
  status: BusinessStatus;

  // Optional at registration; existing businesses without a pin still work.
  @Prop({ trim: true })
  address?: string;

  @Prop({
    type: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    _id: false,
  })
  location?: { lat: number; lng: number };

  // Filled later from business dashboard
  @Prop()
  coverUrl?: string;

  @Prop({ type: [Types.ObjectId], ref: 'Category', default: [] })
  secondaryCategoryIds: Types.ObjectId[];

  @Prop()
  timing?: string;

  @Prop({ type: Object, default: {} })
  socialLinks?: Record<string, string>;

  @Prop()
  returnPolicy?: string;

  @Prop({ type: [String], default: [] })
  deliveryAreas: string[];

  @Prop()
  estimatedDelivery?: string;

  @Prop()
  whatsappPhone?: string;

  /** Flat delivery fee (PKR) charged once per business order. 0 = free. */
  @Prop({ type: Number, min: 0, default: 0 })
  deliveryFee: number;

  /**
   * Platform commission % charged on delivered order subtotals.
   * Set by admin when approving the shop (null until then).
   */
  @Prop({ type: Number, min: 0, max: 100, default: null })
  commissionPercent: number | null;

  @Prop({ type: Date, default: null })
  commissionSetAt: Date | null;
}

export const BusinessSchema = SchemaFactory.createForClass(Business);
