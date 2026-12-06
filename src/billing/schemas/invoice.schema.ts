import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type InvoiceDocument = HydratedDocument<Invoice>;

export enum InvoiceStatus {
  OPEN = 'open',
  PAID = 'paid',
  OVERDUE = 'overdue',
}

@Schema({ timestamps: true, collection: 'invoices' })
export class Invoice {
  @Prop({ type: Types.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Partner', required: true, index: true })
  partnerId: Types.ObjectId;

  /** YYYY-MM in Asia/Karachi. */
  @Prop({ required: true, trim: true })
  periodKey: string;

  @Prop({ required: true })
  periodStart: Date;

  @Prop({ required: true })
  periodEnd: Date;

  @Prop({ required: true, min: 0, default: 0 })
  orderCount: number;

  @Prop({ required: true, min: 0, default: 0 })
  orderSubtotal: number;

  @Prop({ required: true, min: 0, max: 100 })
  commissionPercent: number;

  @Prop({ required: true, min: 0, default: 0 })
  platformFeeTotal: number;

  @Prop({
    type: String,
    enum: InvoiceStatus,
    default: InvoiceStatus.OPEN,
    index: true,
  })
  status: InvoiceStatus;

  @Prop({ type: Date, default: null })
  paidAt: Date | null;

  @Prop({ type: Date, default: () => new Date() })
  generatedAt: Date;
}

export const InvoiceSchema = SchemaFactory.createForClass(Invoice);
InvoiceSchema.index({ businessId: 1, periodKey: 1 }, { unique: true });
InvoiceSchema.index({ partnerId: 1, periodKey: -1 });
InvoiceSchema.index({ status: 1, periodKey: -1 });
