import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { BusinessesModule } from '../businesses/businesses.module.js';
import {
  BusinessOrder,
  BusinessOrderSchema,
} from '../orders/schemas/business-order.schema.js';
import {
  Partner,
  PartnerSchema,
} from '../partners/schemas/partner.schema.js';
import { Product, ProductSchema } from '../products/schemas/product.schema.js';
import { ApprovedBusinessGuard } from './approved-business.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PartnerGuard, partnerJwtSecret } from './partner.guard.js';

@Module({
  imports: [
    ConfigModule,
    BusinessesModule,
    MongooseModule.forFeature([
      { name: Partner.name, schema: PartnerSchema },
      { name: Product.name, schema: ProductSchema },
      { name: BusinessOrder.name, schema: BusinessOrderSchema },
    ]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: partnerJwtSecret(config),
        signOptions: { expiresIn: '7d' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PartnerGuard, ApprovedBusinessGuard],
  exports: [PartnerGuard, ApprovedBusinessGuard, JwtModule, MongooseModule],
})
export class AuthModule {}
