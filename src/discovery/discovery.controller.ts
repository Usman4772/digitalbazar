import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { clientIp } from './click-ip.js';
import { DiscoveryService } from './discovery.service.js';
import { CartValidateDto } from './dto/cart-validate.dto.js';

@Controller()
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get('feed/reels')
  reels(
    @Query('limit') limit?: string,
    @Query('excludeIds') excludeIds?: string,
  ) {
    return this.discoveryService.reelsFeed(
      Math.min(Number(limit) || 24, 48),
      excludeIds,
    );
  }

  @Get('feed/shopping')
  shoppingFeed(
    @Query('limit') limit?: string,
    @Query('excludeIds') excludeIds?: string,
    @Query('page') page?: string,
    @Query('sort') sort?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('city') city?: string,
    @Query('shop') shop?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
  ) {
    return this.discoveryService.shoppingFeed({
      limit: limit ? Number(limit) : undefined,
      excludeIds,
      page: page ? Number(page) : undefined,
      sort,
      search,
      category,
      city,
      shop,
      minPrice:
        minPrice != null && minPrice !== '' ? Number(minPrice) : undefined,
      maxPrice:
        maxPrice != null && maxPrice !== '' ? Number(maxPrice) : undefined,
    });
  }

  @Get('feed/sales')
  salesFeed(
    @Query('limit') limit?: string,
    @Query('excludeIds') excludeIds?: string,
    @Query('page') page?: string,
    @Query('sort') sort?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('city') city?: string,
    @Query('shop') shop?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
  ) {
    return this.discoveryService.salesFeed({
      limit: limit ? Number(limit) : undefined,
      excludeIds,
      page: page ? Number(page) : undefined,
      sort,
      search,
      category,
      city,
      shop,
      minPrice:
        minPrice != null && minPrice !== '' ? Number(minPrice) : undefined,
      maxPrice:
        maxPrice != null && maxPrice !== '' ? Number(maxPrice) : undefined,
    });
  }

  @Post('catalog/products/:id/click')
  @HttpCode(200)
  recordClick(@Param('id') id: string, @Req() req: Request) {
    return this.discoveryService.recordProductClick(id, clientIp(req));
  }

  @Get('feed/category/:slug')
  categoryFeed(
    @Param('slug') slug: string,
    @Query('limit') limit?: string,
    @Query('excludeIds') excludeIds?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('search') search?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: string,
  ) {
    return this.discoveryService.categoryFeed(slug, {
      limit: limit ? Number(limit) : undefined,
      excludeIds,
      minPrice: minPrice != null && minPrice !== '' ? Number(minPrice) : undefined,
      maxPrice: maxPrice != null && maxPrice !== '' ? Number(maxPrice) : undefined,
      search,
      sort,
      page: page ? Number(page) : undefined,
    });
  }

  @Get('shops')
  shops(
    @Query('category') category?: string,
    @Query('city') city?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.discoveryService.listShops({
      category,
      city,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('shops/:slug')
  shopDetail(@Param('slug') slug: string) {
    return this.discoveryService.shopDetail(slug);
  }

  @Get('shops/:slug/products')
  shopProducts(
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('sales') sales?: string,
  ) {
    const salesOnly =
      sales === '1' || sales === 'true' || sales === 'yes';
    return this.discoveryService.shopProducts(
      slug,
      page ? Number(page) : 1,
      limit ? Number(limit) : 20,
      { salesOnly },
    );
  }

  @Get('catalog/products/:id')
  productDetail(@Param('id') id: string) {
    return this.discoveryService.productDetail(id);
  }

  @Post('catalog/cart/validate')
  @HttpCode(200)
  validateCart(@Body() dto: CartValidateDto) {
    return this.discoveryService.validateCart(dto.items);
  }
}
