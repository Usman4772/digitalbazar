import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesModule } from '../categories/categories.module.js';
import { CloudinaryModule } from '../cloudinary/cloudinary.module.js';
import {
  Partner,
  PartnerSchema,
} from '../partners/schemas/partner.schema.js';
import { BusinessesController } from './businesses.controller.js';
import { BusinessesService } from './businesses.service.js';
import { Business, BusinessSchema } from './schemas/business.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Business.name, schema: BusinessSchema },
      { name: Partner.name, schema: PartnerSchema },
    ]),
    CategoriesModule,
    CloudinaryModule,
  ],
  controllers: [BusinessesController],
  providers: [BusinessesService],
  exports: [BusinessesService],
})
export class BusinessesModule {}
