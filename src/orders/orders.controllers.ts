import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ApprovedBusiness,
} from '../auth/approved-business.decorator.js';
import { ApprovedBusinessGuard } from '../auth/approved-business.guard.js';
import { CurrentPartner } from '../auth/partner.decorator.js';
import {
  PartnerGuard,
  partnerJwtSecret,
  type PartnerJwtPayload,
} from '../auth/partner.guard.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { PartnerOrdersService } from './partner-orders.service.js';

/** Public (customer) checkout — no login for customers yet. */
@Controller('checkout')
export class CheckoutController {
  constructor(
    private readonly checkoutService: CheckoutService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(201)
  place(
    @Body() dto: CheckoutDto,
    @Headers('authorization') authorization?: string,
  ) {
    return this.checkoutService.placeCheckout(
      dto,
      this.optionalPartnerId(authorization),
    );
  }

  /** Soft-read a partner JWT if present; checkout stays public for customers. */
  private optionalPartnerId(authorization?: string): string | null {
    if (!authorization?.startsWith('Bearer ')) return null;
    const token = authorization.slice('Bearer '.length).trim();
    try {
      const payload = this.jwt.verify<{ sub?: string; role?: string }>(token, {
        secret: partnerJwtSecret(this.config),
      });
      if (
        payload.sub &&
        (payload.role === 'partner' || payload.role === 'business_owner')
      ) {
        return payload.sub;
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Public tracking: status, items and totals only. No customer phone or address.
   * Accepts the full checkout ObjectId or the 8-character short number.
   */
  @Get('track/:code')
  track(@Param('code') code: string) {
    return this.checkoutService.getTracking(code);
  }

  /** Order confirmation; requires the phone number used at checkout. */
  @Get(':id')
  getOne(@Param('id') id: string, @Query('phone') phone: string) {
    return this.checkoutService.getForCustomer(id, phone);
  }
}

@Controller('business-orders')
@UseGuards(PartnerGuard, ApprovedBusinessGuard)
export class BusinessOrdersController {
  constructor(private readonly ordersService: PartnerOrdersService) {}

  @Get()
  @ApprovedBusiness({ source: 'query', key: 'businessId', required: true })
  list(
    @CurrentPartner() partner: PartnerJwtPayload,
    @Query('businessId') businessId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.ordersService.list(partner.sub, {
      businessId,
      status,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(':id')
  @ApprovedBusiness({ source: 'order', key: 'id', required: true })
  getOne(@Param('id') id: string, @CurrentPartner() partner: PartnerJwtPayload) {
    return this.ordersService.getOne(id, partner.sub);
  }

  @Patch(':id/status')
  @ApprovedBusiness({ source: 'order', key: 'id', required: true })
  advance(
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.ordersService.advanceStatus(id, partner.sub, dto.status);
  }
}

@Controller('analytics')
@UseGuards(PartnerGuard, ApprovedBusinessGuard)
export class AnalyticsController {
  constructor(private readonly ordersService: PartnerOrdersService) {}

  @Get('business/:businessId')
  @ApprovedBusiness({ source: 'param', key: 'businessId', required: true })
  business(
    @Param('businessId') businessId: string,
    @CurrentPartner() partner: PartnerJwtPayload,
    @Query('days') days?: string,
  ) {
    return this.ordersService.analytics(partner.sub, businessId, days ? Number(days) : 30);
  }
}
