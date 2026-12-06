import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  OrderContact,
  OrderContactSchema,
  ShippingAddress,
  ShippingAddressSchema,
} from './shared.js';

export type CheckoutDocument = HydratedDocument<Checkout>;

export enum CheckoutStatus {
  PLACED = 'placed',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/** One customer submission. Splits into one business order per business. */
@Schema({ timestamps: true, collection: 'checkouts' })
export class Checkout {
  @Prop({ type: Types.ObjectId, ref: 'Customer', required: true, index: true })
  customerId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Payment', required: true })
  paymentId: Types.ObjectId;

  @Prop({ type: [Types.ObjectId], ref: 'BusinessOrder', default: [] })
  businessOrderIds: Types.ObjectId[];

  @Prop({ type: OrderContactSchema, required: true })
  contact: OrderContact;

  @Prop({ type: ShippingAddressSchema, required: true })
  shippingAddress: ShippingAddress;

  @Prop({ required: true, min: 1 })
  itemsCount: number;

  @Prop({ required: true, min: 0 })
  subtotal: number;

  @Prop({ required: true, min: 0 })
  deliveryTotal: number;

  @Prop({ required: true, min: 0 })
  total: number;

  @Prop({ type: String, enum: CheckoutStatus, default: CheckoutStatus.PLACED })
  status: CheckoutStatus;

  @Prop({ required: true, unique: true })
  idempotencyKey: string;
}

export const CheckoutSchema = SchemaFactory.createForClass(Checkout);
