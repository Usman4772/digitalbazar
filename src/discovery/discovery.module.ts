import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Business,
  BusinessSchema,
} from '../businesses/schemas/business.schema.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { Product, ProductSchema } from '../products/schemas/product.schema.js';
import { DiscoveryController } from './discovery.controller.js';
import { DiscoveryService } from './discovery.service.js';
import {
  ProductClick,
  ProductClickSchema,
} from './schemas/product-click.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Business.name, schema: BusinessSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductClick.name, schema: ProductClickSchema },
    ]),
    CategoriesModule,
  ],
  controllers: [DiscoveryController],
  providers: [DiscoveryService],
})
export class DiscoveryModule {}
