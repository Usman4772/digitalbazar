import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApprovedBusiness,
} from '../auth/approved-business.decorator.js';
import { ApprovedBusinessGuard } from '../auth/approved-business.guard.js';
import { CurrentPartner } from '../auth/partner.decorator.js';
import { PartnerGuard, type PartnerJwtPayload } from '../auth/partner.guard.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { PRESET_COLORS } from './product-colors.js';
import { PRODUCT_SIZES } from './product-sizes.js';
import { ProductsService } from './products.service.js';

@Controller('products')
@UseGuards(PartnerGuard, ApprovedBusinessGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get('sizes')
  @ApprovedBusiness({ source: 'any' })
  sizes() {
    return PRODUCT_SIZES.map((size) => ({
      value: size,
      label:
        size === 'XS'
          ? 'Extra Small (XS)'
          : size === 'S'
            ? 'Small (S)'
            : size === 'M'
              ? 'Medium (M)'
              : size === 'L'
                ? 'Large (L)'
                : size === 'XL'
                  ? 'XL'
                  : 'XXL',
    }));
  }

  @Get()
  @ApprovedBusiness({ source: 'query', key: 'businessId', required: true })
  list(
    @Query('businessId') businessId: string,
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.productsService.listForBusiness(businessId, partner.sub);
  }

  @Get('colors')
  @ApprovedBusiness({ source: 'any' })
  colors() {
    return PRESET_COLORS;
  }

  @Get(':id')
  @ApprovedBusiness({ source: 'product', key: 'id', required: true })
  getOne(@Param('id') id: string, @CurrentPartner() partner: PartnerJwtPayload) {
    return this.productsService.getOne(id, partner.sub);
  }

  @Post()
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024, files: 60 },
    }),
  )
  @ApprovedBusiness({ source: 'auto', required: true })
  create(
    @Body() dto: CreateProductDto,
    @UploadedFiles() images: Express.Multer.File[] = [],
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.productsService.create(partner.sub, dto, images);
  }

  @Patch(':id')
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024, files: 60 },
    }),
  )
  @ApprovedBusiness({ source: 'product', key: 'id', required: true })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
    @UploadedFiles() images: Express.Multer.File[] = [],
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.productsService.update(id, partner.sub, dto, images);
  }

  @Delete(':id')
  @ApprovedBusiness({ source: 'product', key: 'id', required: true })
  remove(@Param('id') id: string, @CurrentPartner() partner: PartnerJwtPayload) {
    return this.productsService.softDelete(id, partner.sub);
  }
}
