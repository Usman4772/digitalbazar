import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Connection } from 'mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  computePlatformFee,
  resolveCommissionPercent,
} from '../billing/platform-fee.js';
import {
  Business,
  BusinessDocument,
  BusinessStatus,
} from '../businesses/schemas/business.schema.js';
import { normalizePakistaniPhone, PAKISTANI_PHONE_MESSAGE } from '../common/phone.js';
import {
  effectiveSellingPrice,
  isDiscountActive,
  stockStatusFromTotal,
} from '../products/product-pricing.js';
import { findVariant } from '../products/product-variants.js';
import { productOptionLabel } from '../discovery/discovery.helpers.js';
import {
  DiscountType,
  Product,
  ProductDocument,
} from '../products/schemas/product.schema.js';
import { CHECKOUT_PLACED, type CheckoutPlacedEvent } from './checkout.events.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import {
  BusinessOrder,
  BusinessOrderDocument,
  BusinessOrderStatus,
} from './schemas/business-order.schema.js';
import { Checkout, CheckoutDocument, CheckoutStatus } from './schemas/checkout.schema.js';
import { Customer, CustomerDocument } from './schemas/customer.schema.js';
import {
  Payment,
  PaymentDocument,
  PaymentMethod,
  PaymentStatus,
} from './schemas/payment.schema.js';

type PricedLine = {
  productId: Types.ObjectId;
  colorVariantId: Types.ObjectId;
  variantId: Types.ObjectId;
  businessId: string;
  partnerId: Types.ObjectId;
  name: string;
  image?: string;
  color: string | null;
  hex: string | null;
  size: string;
  optionLabel: string | null;
  qty: number;
  unitPrice: number;
  listPrice: number;
  discount: { type: string; value: number };
  unitCost: number;
  lineTotal: number;
  lineCost: number;
};

export type ShortItem = {
  productId: string;
  variantId: string;
  name?: string;
  color?: string | null;
  size?: string;
  requested: number;
  available: number;
  reason: 'unavailable' | 'insufficient_stock';
};


/** Last 8 hex chars of the checkout ObjectId, shown as the short order number. */
export function checkoutShortId(id: string | Types.ObjectId) {
  return String(id).slice(-8).toUpperCase();
}

function parseCheckoutCode(raw: string): { full?: string; short?: string } {
  const code = (raw ?? '').trim().replace(/^#/, '').toLowerCase();
  if (/^[a-f0-9]{24}$/.test(code)) return { full: code };
  if (/^[a-f0-9]{8}$/.test(code)) return { short: code };
  return {};
}

@Injectable()
export class CheckoutService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(Business.name) private readonly businessModel: Model<BusinessDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    @InjectModel(Checkout.name) private readonly checkoutModel: Model<CheckoutDocument>,
    @InjectModel(BusinessOrder.name)
    private readonly businessOrderModel: Model<BusinessOrderDocument>,
    @InjectModel(Payment.name) private readonly paymentModel: Model<PaymentDocument>,
    private readonly events: EventEmitter2,
  ) {}

  async placeCheckout(dto: CheckoutDto, partnerId?: string | null) {
    const phone = normalizePakistaniPhone(dto.contact.phone);
    if (!phone) throw new BadRequestException(PAKISTANI_PHONE_MESSAGE);

    // Idempotency: a repeated submit returns the original checkout.
    const existing = await this.checkoutModel
      .findOne({ idempotencyKey: dto.idempotencyKey })
      .lean()
      .exec();
    if (existing) return this.toPublicCheckout(existing._id, true);

    // Merge duplicate lines for the same variant.
    const merged = new Map<string, { productId: string; variantId: string; qty: number }>();
    for (const item of dto.items) {
      const key = `${item.productId}:${item.variantId}`;
      const prev = merged.get(key);
      merged.set(key, {
        productId: item.productId,
        variantId: item.variantId,
        qty: (prev?.qty ?? 0) + item.qty,
      });
    }
    const items = [...merged.values()];

    // 1. Load every product in one query and price on the server.
    const products = await this.productModel
      .find({
        _id: { $in: [...new Set(items.map((i) => i.productId))].map((id) => new Types.ObjectId(id)) },
        isDeleted: false,
      })
      .lean()
      .exec();
    const productById = new Map(products.map((p) => [String(p._id), p]));

    // 2. Load all businesses (delivery fees) in one query.
    const businessIds = [...new Set(products.map((p) => String(p.businessId)))];
    const businesses = await this.businessModel
      .find({
        _id: { $in: businessIds.map((id) => new Types.ObjectId(id)) },
        status: BusinessStatus.APPROVED,
      })
      .lean()
      .exec();
    const businessById = new Map(businesses.map((b) => [String(b._id), b]));

    // Partners cannot buy from shops they own.
    if (partnerId && isValidObjectId(partnerId)) {
      const ownsAny = businesses.some(
        (b) => String(b.partnerId) === String(partnerId),
      );
      if (ownsAny) {
        throw new BadRequestException(
          'You cannot purchase products from your own shop',
        );
      }
    }

    const short: ShortItem[] = [];
    const lines: PricedLine[] = [];
    for (const item of items) {
      const product = productById.get(item.productId);
      const business = product ? businessById.get(String(product.businessId)) : undefined;
      const found = product ? findVariant(product.colorVariants, item.variantId) : null;
      if (!product || !business || !found) {
        short.push({ ...item, requested: item.qty, available: 0, reason: 'unavailable' });
        continue;
      }
      const { colorVariant, size } = found;
      if (size.stock < item.qty) {
        short.push({
          ...item,
          name: product.name,
          color: colorVariant.color,
          size: size.size,
          requested: item.qty,
          available: size.stock,
          reason: 'insufficient_stock',
        });
        continue;
      }
      const unitPrice = effectiveSellingPrice(colorVariant);
      const discountActive = isDiscountActive(
        colorVariant.discountType ?? DiscountType.NONE,
        colorVariant.discountEndsAt ?? null,
      );
      lines.push({
        productId: product._id,
        colorVariantId: colorVariant._id,
        variantId: size._id,
        businessId: String(business._id),
        partnerId: business.partnerId,
        name: product.name,
        image: colorVariant.images[0],
        color: colorVariant.color ?? null,
        hex: colorVariant.hex ?? null,
        size: size.size,
        optionLabel: productOptionLabel(product),
        qty: item.qty,
        unitPrice,
        listPrice: colorVariant.price,
        discount: {
          type: discountActive ? colorVariant.discountType : DiscountType.NONE,
          value: discountActive ? (colorVariant.discountValue ?? 0) : 0,
        },
        unitCost: colorVariant.costPrice,
        lineTotal: unitPrice * item.qty,
        lineCost: colorVariant.costPrice * item.qty,
      });
    }
    if (short.length) this.throwShort(short);

    // 3. Group by business; delivery fee is charged once per business.
    const groups = new Map<string, PricedLine[]>();
    for (const line of lines) {
      groups.set(line.businessId, [...(groups.get(line.businessId) ?? []), line]);
    }

    const checkoutId = new Types.ObjectId();
    const paymentId = new Types.ObjectId();
    const now = new Date();
    const contact = {
      fullName: dto.contact.fullName.trim(),
      phone,
      ...(dto.contact.email ? { email: dto.contact.email.trim().toLowerCase() } : {}),
    };
    const shippingAddress = {
      line1: dto.shippingAddress.line1.trim(),
      area: dto.shippingAddress.area.trim(),
      city: dto.shippingAddress.city.trim(),
      ...(dto.shippingAddress.notes?.trim() ? { notes: dto.shippingAddress.notes.trim() } : {}),
      ...(dto.shippingAddress.location ? { location: dto.shippingAddress.location } : {}),
    };

    const orderDocs = [...groups.entries()].map(([businessId, group]) => {
      const business = businessById.get(businessId)!;
      const subtotal = group.reduce((s, l) => s + l.lineTotal, 0);
      const deliveryFee = Math.max(0, business.deliveryFee ?? 0);
      const commissionPercent = resolveCommissionPercent(
        business.commissionPercent,
      );
      const platformFee = computePlatformFee(subtotal, commissionPercent);
      return {
        _id: new Types.ObjectId(),
        checkoutId,
        businessId: business._id,
        partnerId: business.partnerId,
        businessSnapshot: { name: business.name, slug: business.slug, logoUrl: business.logoUrl },
        contact,
        shippingAddress,
        items: group.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          name: l.name,
          image: l.image,
          color: l.color,
          hex: l.hex,
          size: l.size,
          optionLabel: l.optionLabel,
          qty: l.qty,
          unitPrice: l.unitPrice,
          listPrice: l.listPrice,
          discount: l.discount,
          unitCost: l.unitCost,
          lineTotal: l.lineTotal,
          lineCost: l.lineCost,
        })),
        itemsCount: group.reduce((s, l) => s + l.qty, 0),
        subtotal,
        deliveryFee,
        total: subtotal + deliveryFee,
        costTotal: group.reduce((s, l) => s + l.lineCost, 0),
        commissionPercent,
        platformFee,
        acceptedAt: null,
        status: BusinessOrderStatus.PENDING,
        statusHistory: [{ status: BusinessOrderStatus.PENDING, at: now }],
      };
    });
    const subtotal = orderDocs.reduce((s, o) => s + o.subtotal, 0);
    const deliveryTotal = orderDocs.reduce((s, o) => s + o.deliveryFee, 0);
    const total = subtotal + deliveryTotal;

    // 4. Everything that writes happens in one transaction.
    const session = await this.connection.startSession();
    let customerId: Types.ObjectId;
    try {
      customerId = await session.withTransaction(async () => {
        const customer = await this.upsertCustomer(contact, shippingAddress, session);

        const stockShort: ShortItem[] = [];
        const touchedProductIds = new Set<string>();
        for (const line of lines) {
          const res = await this.productModel.updateOne(
            {
              _id: line.productId,
              isDeleted: false,
              colorVariants: {
                $elemMatch: {
                  _id: line.colorVariantId,
                  sizes: { $elemMatch: { _id: line.variantId, stock: { $gte: line.qty } } },
                },
              },
            },
            { $inc: { 'colorVariants.$[c].sizes.$[s].stock': -line.qty, totalStock: -line.qty } },
            {
              arrayFilters: [{ 'c._id': line.colorVariantId }, { 's._id': line.variantId }],
              session,
            },
          );
          if (res.modifiedCount !== 1) {
            stockShort.push({
              productId: String(line.productId),
              variantId: String(line.variantId),
              name: line.name,
              color: line.color,
              size: line.size,
              requested: line.qty,
              available: await this.currentStock(line, session),
              reason: 'insufficient_stock',
            });
          } else {
            touchedProductIds.add(String(line.productId));
          }
        }
        // Throwing aborts the transaction, so no stock is taken.
        if (stockShort.length) this.throwShort(stockShort);

        // Persist stockStatus from the new totalStock after purchases.
        for (const productId of touchedProductIds) {
          const oid = new Types.ObjectId(productId);
          const row = await this.productModel
            .findById(oid)
            .select('totalStock')
            .session(session)
            .lean()
            .exec();
          if (!row) continue;
          await this.productModel.updateOne(
            { _id: oid },
            {
              $set: {
                stockStatus: stockStatusFromTotal(Number(row.totalStock ?? 0)),
              },
            },
            { session },
          );
        }

        await this.businessOrderModel.insertMany(
          orderDocs.map((o) => ({ ...o, customerId: customer._id })),
          { session },
        );
        await this.paymentModel.create(
          [
            {
              _id: paymentId,
              checkoutId,
              customerId: customer._id,
              method: PaymentMethod.COD,
              amount: total,
              status: PaymentStatus.PENDING,
            },
          ],
          { session },
        );
        await this.checkoutModel.create(
          [
            {
              _id: checkoutId,
              customerId: customer._id,
              paymentId,
              businessOrderIds: orderDocs.map((o) => o._id),
              contact,
              shippingAddress,
              itemsCount: orderDocs.reduce((s, o) => s + o.itemsCount, 0),
              subtotal,
              deliveryTotal,
              total,
              status: CheckoutStatus.PLACED,
              idempotencyKey: dto.idempotencyKey,
            },
          ],
          { session },
        );
        return customer._id;
      });
    } catch (error: unknown) {
      if (this.isDuplicateKey(error, 'idempotencyKey')) {
        const again = await this.checkoutModel.findOne({ idempotencyKey: dto.idempotencyKey }).lean();
        if (again) return this.toPublicCheckout(again._id, true);
      }
      throw error;
    } finally {
      await session.endSession();
    }

    // 5. After commit: side jobs.
    const event: CheckoutPlacedEvent = {
      checkoutId: String(checkoutId),
      customerId: String(customerId),
      total,
      businessOrders: orderDocs.map((o) => ({
        id: String(o._id),
        businessId: String(o.businessId),
        partnerId: String(o.partnerId),
        total: o.total,
      })),
    };
    this.events.emit(CHECKOUT_PLACED, event);

    return this.toPublicCheckout(checkoutId, false);
  }

  private async upsertCustomer(
    contact: { fullName: string; phone: string; email?: string },
    address: Record<string, unknown>,
    session: ClientSession,
  ) {
    const customer = await this.customerModel.findOneAndUpdate(
      { phone: contact.phone },
      {
        $set: {
          fullName: contact.fullName,
          ...(contact.email ? { email: contact.email } : {}),
        },
        $setOnInsert: { phone: contact.phone },
        $addToSet: { addresses: address },
      },
      { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
    );
    if (!customer) throw new UnprocessableEntityException('Could not save customer');
    return customer;
  }

  private async currentStock(line: PricedLine, session: ClientSession) {
    const product = await this.productModel
      .findById(line.productId)
      .session(session)
      .lean()
      .exec();
    const found = product ? findVariant(product.colorVariants, String(line.variantId)) : null;
    return found?.size.stock ?? 0;
  }

  private throwShort(items: ShortItem[]): never {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: 'Some items are no longer available in the requested quantity',
      shortItems: items,
    });
  }

  private isDuplicateKey(error: unknown, field: string) {
    const e = error as { code?: number; keyPattern?: Record<string, unknown> } | null;
    return e?.code === 11000 && Boolean(e.keyPattern?.[field]);
  }

  /** Public confirmation view — never includes cost fields. */
  async toPublicCheckout(id: Types.ObjectId | string, duplicate: boolean) {
    const checkout = await this.checkoutModel.findById(id).lean().exec();
    if (!checkout) throw new NotFoundException('Order not found');
    const [orders, payment] = await Promise.all([
      this.businessOrderModel
        .find({ _id: { $in: checkout.businessOrderIds } })
        .lean()
        .exec(),
      this.paymentModel.findById(checkout.paymentId).lean().exec(),
    ]);
    return {
      id: String(checkout._id),
      shortId: checkoutShortId(checkout._id),
      duplicate,
      status: checkout.status,
      createdAt: (checkout as { createdAt?: Date }).createdAt,
      contact: checkout.contact,
      shippingAddress: checkout.shippingAddress,
      itemsCount: checkout.itemsCount,
      subtotal: checkout.subtotal,
      deliveryTotal: checkout.deliveryTotal,
      total: checkout.total,
      payment: payment
        ? { method: payment.method, status: payment.status, amount: payment.amount }
        : null,
      businessOrders: orders.map((o) => ({
        id: String(o._id),
        status: o.status,
        business: o.businessSnapshot,
        items: o.items.map((i) => ({
          productId: String(i.productId),
          variantId: String(i.variantId),
          name: i.name,
          image: i.image,
          color: i.color,
          hex: i.hex,
          size: i.size,
          optionLabel: i.optionLabel,
          qty: i.qty,
          unitPrice: i.unitPrice,
          listPrice: i.listPrice,
          lineTotal: i.lineTotal,
        })),
        itemsCount: o.itemsCount,
        subtotal: o.subtotal,
        deliveryFee: o.deliveryFee,
        total: o.total,
      })),
    };
  }

  /** Confirmation lookup: the phone used at checkout is required. */
  async getForCustomer(id: string, phoneRaw: string) {
    const phone = normalizePakistaniPhone(phoneRaw ?? '');
    if (!isValidObjectId(id) || !phone) throw new NotFoundException('Order not found');
    const checkout = await this.checkoutModel
      .findOne({ _id: id, 'contact.phone': phone })
      .select('_id')
      .lean()
      .exec();
    if (!checkout) throw new NotFoundException('Order not found');
    return this.toPublicCheckout(checkout._id, false);
  }

  /**
   * Public tracking by the full checkout id or the 8-character short number.
   * Never includes the customer's phone, address or name.
   */
  async getTracking(code: string) {
    const checkoutId = await this.resolveCheckoutId(code);
    const checkout = await this.checkoutModel.findById(checkoutId).lean().exec();
    if (!checkout) throw new NotFoundException('Order not found');
    const orders = await this.businessOrderModel
      .find({ _id: { $in: checkout.businessOrderIds } })
      .lean()
      .exec();
    return {
      id: String(checkout._id),
      shortId: checkoutShortId(checkout._id),
      status: checkout.status,
      createdAt: (checkout as { createdAt?: Date }).createdAt,
      itemsCount: checkout.itemsCount,
      subtotal: checkout.subtotal,
      deliveryTotal: checkout.deliveryTotal,
      total: checkout.total,
      businessOrders: orders.map((o) => ({
        id: String(o._id),
        status: o.status,
        statusHistory: (o.statusHistory ?? []).map((h) => ({
          status: h.status,
          at: h.at,
        })),
        business: o.businessSnapshot,
        items: o.items.map((i) => ({
          productId: String(i.productId),
          variantId: String(i.variantId),
          name: i.name,
          image: i.image,
          color: i.color,
          hex: i.hex,
          size: i.size,
          optionLabel: i.optionLabel,
          qty: i.qty,
          unitPrice: i.unitPrice,
          listPrice: i.listPrice,
          lineTotal: i.lineTotal,
        })),
        itemsCount: o.itemsCount,
        subtotal: o.subtotal,
        deliveryFee: o.deliveryFee,
        total: o.total,
      })),
    };
  }

  private async resolveCheckoutId(raw: string) {
    const parsed = parseCheckoutCode(raw);
    if (parsed.full) {
      const found = await this.checkoutModel.exists({ _id: parsed.full });
      if (!found) throw new NotFoundException('Order not found');
      return parsed.full;
    }
    if (parsed.short) {
      const matches = await this.checkoutModel
        .find({
          $expr: {
            $eq: [{ $substrBytes: [{ $toString: '$_id' }, 16, 8] }, parsed.short],
          },
        })
        .select('_id')
        .limit(2)
        .lean()
        .exec();
      if (matches.length === 1) return matches[0]._id;
      if (matches.length > 1) {
        throw new BadRequestException(
          'More than one order matches that short number. Enter the full order ID.',
        );
      }
    }
    throw new NotFoundException('Order not found');
  }
}
