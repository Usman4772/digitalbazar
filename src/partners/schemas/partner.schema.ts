import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PartnerDocument = HydratedDocument<Partner>;

/** A partner is a person who owns one or more businesses and can log in. */
export enum PartnerRole {
  PARTNER = 'partner',
}

@Schema({ timestamps: true, collection: 'partners' })
export class Partner {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, trim: true })
  phone: string;

  @Prop({ required: true })
  passwordHash: string;

  @Prop({
    type: String,
    enum: PartnerRole,
    default: PartnerRole.PARTNER,
  })
  role: PartnerRole;
}

export const PartnerSchema = SchemaFactory.createForClass(Partner);
