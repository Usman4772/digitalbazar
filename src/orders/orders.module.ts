import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { Invoice, InvoiceSchema } from '../billing/schemas/invoice.schema.js';
import { BusinessesModule } from '../businesses/businesses.module.js';
import { Business, BusinessSchema } from '../businesses/schemas/business.schema.js';
import { Product, ProductSchema } from '../products/schemas/product.schema.js';
import { CheckoutListener } from './checkout.listener.js';
import { CheckoutService } from './checkout.service.js';
import {
  AnalyticsController,
  BusinessOrdersController,
  CheckoutController,
} from './orders.controllers.js';
import { PartnerOrdersService } from './partner-orders.service.js';
import { BusinessOrder, BusinessOrderSchema } from './schemas/business-order.schema.js';
import { Checkout, CheckoutSchema } from './schemas/checkout.schema.js';
import { Customer, CustomerSchema } from './schemas/customer.schema.js';
import { Payment, PaymentSchema } from './schemas/payment.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: Business.name, schema: BusinessSchema },
      { name: Customer.name, schema: CustomerSchema },
      { name: Checkout.name, schema: CheckoutSchema },
      { name: BusinessOrder.name, schema: BusinessOrderSchema },
      { name: Payment.name, schema: PaymentSchema },
      { name: Invoice.name, schema: InvoiceSchema },
    ]),
    AuthModule,
    BusinessesModule,
  ],
  controllers: [CheckoutController, BusinessOrdersController, AnalyticsController],
  providers: [CheckoutService, PartnerOrdersService, CheckoutListener],
  exports: [MongooseModule],
})
export class OrdersModule {}
