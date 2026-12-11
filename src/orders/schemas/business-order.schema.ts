import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  OrderContact,
  OrderContactSchema,
  ShippingAddress,
  ShippingAddressSchema,
} from './shared.js';

export type BusinessOrderDocument = HydratedDocument<BusinessOrder>;

export enum BusinessOrderStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  SHIPPED = 'shipped',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

/** The only allowed forward transitions for a partner. */
export const NEXT_STATUS: Partial<Record<BusinessOrderStatus, BusinessOrderStatus>> = {
  [BusinessOrderStatus.PENDING]: BusinessOrderStatus.CONFIRMED,
  [BusinessOrderStatus.CONFIRMED]: BusinessOrderStatus.SHIPPED,
  [BusinessOrderStatus.SHIPPED]: BusinessOrderStatus.DELIVERED,
};

/** Platform fee is owed once the partner accepts (and for later statuses). */
export const FEE_DUE_STATUSES: BusinessOrderStatus[] = [
  BusinessOrderStatus.CONFIRMED,
  BusinessOrderStatus.SHIPPED,
  BusinessOrderStatus.DELIVERED,
];

@Schema({ _id: false })
export class BusinessSnapshot {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  slug: string;

  @Prop()
  logoUrl?: string;
}
const BusinessSnapshotSchema = SchemaFactory.createForClass(BusinessSnapshot);

@Schema({ _id: false })
export class ItemDiscount {
  @Prop({ required: true })
  type: string;

  @Prop({ required: true, min: 0 })
  value: number;
}
const ItemDiscountSchema = SchemaFactory.createForClass(ItemDiscount);

/** Snapshot of what was bought, frozen at checkout time. */
@Schema({ _id: false })
export class BusinessOrderItem {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  /** The size-row id inside the product's color variant. */
  @Prop({ type: Types.ObjectId, required: true })
  variantId: Types.ObjectId;

  @Prop({ required: true })
  name: string;

  @Prop()
  image?: string;

  @Prop({ type: String, default: null })
  color: string | null;

  @Prop({ type: String, default: null })
  hex: string | null;

  @Prop({ required: true })
  size: string;

  /**
   * What the size value is called ("Size", "Ring size", "Volume", …) at
   * checkout time. Null when the product has no options (size = "Standard");
   * missing on orders placed before option schemes — show as "Size".
   */
  @Prop({ type: String, default: undefined })
  optionLabel?: string | null;

  @Prop({ required: true, min: 1 })
  qty: number;

  /** Final price per unit (after discount). */
  @Prop({ required: true, min: 0 })
  unitPrice: number;

  /** List price before discount, plus the discount applied. */
  @Prop({ required: true, min: 0 })
  listPrice: number;

  @Prop({ type: ItemDiscountSchema, required: true })
  discount: ItemDiscount;

  /** Partner cost per unit at checkout time (partner-only). */
  @Prop({ required: true, min: 0 })
  unitCost: number;

  @Prop({ required: true, min: 0 })
  lineTotal: number;

  @Prop({ required: true, min: 0 })
  lineCost: number;
}
const BusinessOrderItemSchema = SchemaFactory.createForClass(BusinessOrderItem);

@Schema({ _id: false })
export class StatusEntry {
  @Prop({ type: String, enum: BusinessOrderStatus, required: true })
  status: BusinessOrderStatus;

  @Prop({ required: true })
  at: Date;
}
const StatusEntrySchema = SchemaFactory.createForClass(StatusEntry);

@Schema({ timestamps: true, collection: 'business_orders' })
export class BusinessOrder {
  @Prop({ type: Types.ObjectId, ref: 'Checkout', required: true })
  checkoutId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Customer', required: true })
  customerId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Business', required: true })
  businessId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Partner', required: true })
  partnerId: Types.ObjectId;

  @Prop({ type: BusinessSnapshotSchema, required: true })
  businessSnapshot: BusinessSnapshot;

  @Prop({ type: OrderContactSchema, required: true })
  contact: OrderContact;

  @Prop({ type: ShippingAddressSchema, required: true })
  shippingAddress: ShippingAddress;

  @Prop({ type: [BusinessOrderItemSchema], required: true })
  items: BusinessOrderItem[];

  @Prop({ required: true, min: 1 })
  itemsCount: number;

  @Prop({ required: true, min: 0 })
  subtotal: number;

  @Prop({ required: true, min: 0 })
  deliveryFee: number;

  @Prop({ required: true, min: 0 })
  total: number;

  /** Partner-only: Σ lineCost, for profit. */
  @Prop({ required: true, min: 0 })
  costTotal: number;

  /**
   * Snapshot of the shop's platform commission % at checkout.
   * Used so later % changes don't rewrite history.
   */
  @Prop({ type: Number, min: 0, max: 100, default: 0 })
  commissionPercent: number;

  /** Platform fee = round(subtotal × commissionPercent / 100). Accrues for invoices. */
  @Prop({ type: Number, min: 0, default: 0 })
  platformFee: number;

  /**
   * When the partner accepted the order (`confirmed`). Platform fee becomes due
   * at this moment; invoices bill by this timestamp.
   */
  @Prop({ type: Date, default: null })
  acceptedAt: Date | null;

  @Prop({ type: String, enum: BusinessOrderStatus, default: BusinessOrderStatus.PENDING })
  status: BusinessOrderStatus;

  @Prop({ type: [StatusEntrySchema], default: [] })
  statusHistory: StatusEntry[];
}

export const BusinessOrderSchema = SchemaFactory.createForClass(BusinessOrder);
BusinessOrderSchema.index({ partnerId: 1, createdAt: -1 });
BusinessOrderSchema.index({ businessId: 1, createdAt: -1 });
BusinessOrderSchema.index({ checkoutId: 1 });
BusinessOrderSchema.index({ businessId: 1, acceptedAt: 1 });
