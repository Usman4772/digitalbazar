import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class GeoPoint {
  @Prop({ required: true })
  lat: number;

  @Prop({ required: true })
  lng: number;
}
export const GeoPointSchema = SchemaFactory.createForClass(GeoPoint);

@Schema({ _id: false })
export class ShippingAddress {
  @Prop({ required: true, trim: true })
  line1: string;

  @Prop({ required: true, trim: true })
  area: string;

  @Prop({ required: true, trim: true })
  city: string;

  @Prop({ trim: true })
  notes?: string;

  @Prop({ type: GeoPointSchema })
  location?: GeoPoint;
}
export const ShippingAddressSchema = SchemaFactory.createForClass(ShippingAddress);

@Schema({ _id: false })
export class OrderContact {
  @Prop({ required: true, trim: true })
  fullName: string;

  @Prop({ required: true, trim: true })
  phone: string;

  @Prop({ trim: true, lowercase: true })
  email?: string;
}
export const OrderContactSchema = SchemaFactory.createForClass(OrderContact);
