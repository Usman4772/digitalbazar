import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { ShippingAddress, ShippingAddressSchema } from './shared.js';

export type CustomerDocument = HydratedDocument<Customer>;

/** A buyer. No login yet — found or created by phone at checkout. */
@Schema({ timestamps: true, collection: 'customers' })
export class Customer {
  @Prop({ required: true, trim: true })
  fullName: string;

  @Prop({ required: true, unique: true, trim: true })
  phone: string;

  @Prop({ trim: true, lowercase: true })
  email?: string;

  @Prop({ type: [ShippingAddressSchema], default: [] })
  addresses: ShippingAddress[];
}

export const CustomerSchema = SchemaFactory.createForClass(Customer);
