import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Business,
  BusinessSchema,
} from '../businesses/schemas/business.schema.js';
import {
  BusinessOrder,
  BusinessOrderSchema,
} from '../orders/schemas/business-order.schema.js';
import { BillingService } from './billing.service.js';
import { Invoice, InvoiceSchema } from './schemas/invoice.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Invoice.name, schema: InvoiceSchema },
      { name: BusinessOrder.name, schema: BusinessOrderSchema },
      { name: Business.name, schema: BusinessSchema },
    ]),
  ],
  providers: [BillingService],
  exports: [BillingService, MongooseModule],
})
export class BillingModule {}
