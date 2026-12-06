import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { BusinessesModule } from '../businesses/businesses.module.js';
import { CloudinaryModule } from '../cloudinary/cloudinary.module.js';
import { DiscountExpiryService } from './discount-expiry.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import {
  BusinessOrder,
  BusinessOrderSchema,
} from '../orders/schemas/business-order.schema.js';
import { Product, ProductSchema } from './schemas/product.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: BusinessOrder.name, schema: BusinessOrderSchema },
    ]),
    AuthModule,
    BusinessesModule,
    CloudinaryModule,
  ],
  controllers: [ProductsController],
  providers: [ProductsService, DiscountExpiryService],
  exports: [ProductsService],
})
export class ProductsModule {}
