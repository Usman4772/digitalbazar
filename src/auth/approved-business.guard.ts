import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import type { Request } from 'express';
import { BusinessesService } from '../businesses/businesses.service.js';
import {
  BusinessOrder,
  BusinessOrderDocument,
} from '../orders/schemas/business-order.schema.js';
import { Product, ProductDocument } from '../products/schemas/product.schema.js';
import {
  APPROVED_BUSINESS_KEY,
  SKIP_APPROVED_BUSINESS_KEY,
  type ApprovedBusinessMeta,
} from './approved-business.decorator.js';
import type { PartnerJwtPayload } from './partner.guard.js';

type AuthedRequest = Request & {
  partner?: PartnerJwtPayload;
  body?: { businessId?: string };
};

/**
 * Runs after PartnerGuard. Ensures the business being acted on is owned by
 * this partner and has been approved by an admin. Applied on every partner
 * controller; use @SkipApprovedBusiness() for the one route that must stay
 * available to pending accounts (listing their businesses).
 */
@Injectable()
export class ApprovedBusinessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly businessesService: BusinessesService,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(BusinessOrder.name)
    private readonly orderModel: Model<BusinessOrderDocument>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_APPROVED_BUSINESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skip) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const partner = request.partner;
    if (!partner?.sub) {
      throw new UnauthorizedException('Partner token required');
    }

    const meta =
      this.reflector.getAllAndOverride<ApprovedBusinessMeta>(APPROVED_BUSINESS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? { source: 'auto' };

    if (meta.source === 'any') {
      await this.businessesService.assertHasApprovedBusiness(partner.sub);
      return true;
    }

    const businessId = await this.resolveBusinessId(request, partner.sub, meta);
    if (businessId) {
      await this.businessesService.assertApprovedForPartner(businessId, partner.sub);
      return true;
    }

    if (meta.required) {
      throw new BadRequestException('businessId is required');
    }

    // Reference routes (sizes, colors) and any missed partner route: the
    // partner must have at least one approved business.
    await this.businessesService.assertHasApprovedBusiness(partner.sub);
    return true;
  }

  private async resolveBusinessId(
    request: AuthedRequest,
    partnerId: string,
    meta: ApprovedBusinessMeta,
  ): Promise<string | undefined> {
    const key = meta.key;
    switch (meta.source) {
      case 'param':
        return this.asId(request.params?.[key ?? 'id']);
      case 'query':
        return this.asId(this.queryValue(request, key ?? 'businessId'));
      case 'body':
        return this.asId(request.body?.businessId);
      case 'product':
        return this.businessIdFromProduct(this.asId(request.params?.[key ?? 'id']));
      case 'order':
        return this.businessIdFromOrder(
          this.asId(request.params?.[key ?? 'id']),
          partnerId,
        );
      default:
        return this.autoDetect(request, partnerId);
    }
  }

  private async autoDetect(request: AuthedRequest, partnerId: string) {
    const path = (request.originalUrl ?? request.url ?? request.path ?? '').split(
      '?',
    )[0];
    const paramId = this.asId(request.params?.id);

    // Resource routes: the :id is a product or order, not a business.
    if (paramId && /\/products\/[^/]+/.test(path) && !/\/products\/(sizes|colors)/.test(path)) {
      return this.businessIdFromProduct(paramId);
    }
    if (paramId && /\/business-orders\/[^/]+/.test(path)) {
      return this.businessIdFromOrder(paramId, partnerId);
    }

    const direct =
      this.asId(request.params?.businessId) ??
      this.asId(this.queryValue(request, 'businessId')) ??
      this.asId(request.body?.businessId);
    if (direct) return direct;

    // PATCH /auth/me/businesses/:id/settings
    if (paramId && /\/businesses\/[^/]+/.test(path)) return paramId;

    return undefined;
  }

  private async businessIdFromProduct(id: string | undefined) {
    if (!id || !isValidObjectId(id)) {
      throw new NotFoundException('Product not found');
    }
    const product = await this.productModel
      .findOne({ _id: id, isDeleted: { $ne: true } })
      .select('businessId')
      .lean()
      .exec();
    if (!product) throw new NotFoundException('Product not found');
    return String(product.businessId);
  }

  private async businessIdFromOrder(id: string | undefined, partnerId: string) {
    if (!id || !isValidObjectId(id)) {
      throw new NotFoundException('Order not found');
    }
    const order = await this.orderModel
      .findOne({ _id: id })
      .select('businessId partnerId')
      .lean()
      .exec();
    if (!order || String(order.partnerId) !== String(partnerId)) {
      throw new NotFoundException('Order not found');
    }
    return String(order.businessId);
  }

  private queryValue(request: AuthedRequest, key: string) {
    const value = request.query?.[key];
    return Array.isArray(value) ? value[0] : value;
  }

  private asId(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
}
