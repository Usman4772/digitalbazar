import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, PipelineStage } from 'mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Invoice, InvoiceDocument, InvoiceStatus } from '../billing/schemas/invoice.schema.js';
import { BusinessesService } from '../businesses/businesses.service.js';
import {
  Product,
  ProductDocument,
} from '../products/schemas/product.schema.js';
import {
  BusinessOrder,
  BusinessOrderDocument,
  BusinessOrderStatus,
  FEE_DUE_STATUSES,
  NEXT_STATUS,
} from './schemas/business-order.schema.js';
import { Checkout, CheckoutDocument, CheckoutStatus } from './schemas/checkout.schema.js';
import { Payment, PaymentDocument, PaymentStatus } from './schemas/payment.schema.js';

const OPEN_STATUSES = [
  BusinessOrderStatus.PENDING,
  BusinessOrderStatus.CONFIRMED,
  BusinessOrderStatus.SHIPPED,
];

@Injectable()
export class PartnerOrdersService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(BusinessOrder.name)
    private readonly orderModel: Model<BusinessOrderDocument>,
    @InjectModel(Checkout.name) private readonly checkoutModel: Model<CheckoutDocument>,
    @InjectModel(Payment.name) private readonly paymentModel: Model<PaymentDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Invoice.name)
    private readonly invoiceModel: Model<InvoiceDocument>,
    private readonly businessesService: BusinessesService,
  ) {}

  private toView(order: Record<string, unknown>) {
    const o = order as unknown as BusinessOrder & {
      _id: Types.ObjectId;
      createdAt?: Date;
      updatedAt?: Date;
    };
    // Contact phone / full address stay locked until the partner accepts.
    const unlocked = o.status !== BusinessOrderStatus.PENDING;
    return {
      id: String(o._id),
      checkoutId: String(o.checkoutId),
      customerId: String(o.customerId),
      businessId: String(o.businessId),
      businessSnapshot: o.businessSnapshot,
      fulfillmentDetailsUnlocked: unlocked,
      contact: unlocked
        ? {
            fullName: o.contact.fullName,
            phone: o.contact.phone,
            email: o.contact.email,
          }
        : {
            fullName: o.contact.fullName,
            phone: null,
            email: null,
          },
      shippingAddress: unlocked
        ? {
            line1: o.shippingAddress.line1,
            area: o.shippingAddress.area,
            city: o.shippingAddress.city,
            notes: o.shippingAddress.notes,
            location: o.shippingAddress.location,
          }
        : {
            line1: null,
            area: o.shippingAddress.area,
            city: o.shippingAddress.city,
            notes: null,
            location: null,
          },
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
        discount: i.discount,
        unitCost: i.unitCost,
        lineTotal: i.lineTotal,
        lineCost: i.lineCost,
      })),
      itemsCount: o.itemsCount,
      subtotal: o.subtotal,
      deliveryFee: o.deliveryFee,
      total: o.total,
      costTotal: o.costTotal,
      commissionPercent: o.commissionPercent ?? 0,
      platformFee: o.platformFee ?? 0,
      profit: o.subtotal - o.costTotal,
      status: o.status,
      nextStatus: NEXT_STATUS[o.status] ?? null,
      acceptedAt: o.acceptedAt ?? null,
      statusHistory: o.statusHistory,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  }

  async list(
    partnerId: string,
    query: { businessId?: string; status?: string; page?: number; limit?: number },
  ) {
    const filter: Record<string, unknown> = { partnerId: new Types.ObjectId(partnerId) };
    if (query.businessId) {
      await this.businessesService.assertOwnedBy(query.businessId, partnerId);
      filter.businessId = new Types.ObjectId(query.businessId);
    }
    if (query.status) {
      if (!Object.values(BusinessOrderStatus).includes(query.status as BusinessOrderStatus)) {
        throw new BadRequestException('Unknown status');
      }
      filter.status = query.status;
    }
    const limit = Math.min(Math.max(Number(query.limit) || 6, 1), 100);
    const page = Math.max(Number(query.page) || 1, 1);
    const [rows, total, counts] = await Promise.all([
      this.orderModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.orderModel.countDocuments(filter),
      this.orderModel.aggregate<{ _id: string; count: number }>([
        { $match: { ...filter, status: { $exists: true } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);
    return {
      items: rows.map((row) => this.toView(row as unknown as Record<string, unknown>)),
      page,
      limit,
      total,
      hasMore: (page - 1) * limit + rows.length < total,
      statusCounts: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    };
  }

  private async findOwned(id: string, partnerId: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Order not found');
    const order = await this.orderModel
      .findOne({ _id: id, partnerId: new Types.ObjectId(partnerId) })
      .exec();
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async getOne(id: string, partnerId: string) {
    const order = await this.findOwned(id, partnerId);
    return this.toView(order.toObject() as unknown as Record<string, unknown>);
  }

  /** Advances one step: pending → confirmed → shipped → delivered. */
  async advanceStatus(id: string, partnerId: string, status: BusinessOrderStatus) {
    const order = await this.findOwned(id, partnerId);
    const expected = NEXT_STATUS[order.status];
    if (!expected || expected !== status) {
      throw new BadRequestException(
        expected
          ? `Order is ${order.status}; the next step is ${expected}`
          : `Order is already ${order.status}`,
      );
    }

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const now = new Date();
        const $set: Record<string, unknown> = { status };
        // Accepting the order locks in the platform fee due date.
        if (status === BusinessOrderStatus.CONFIRMED) {
          $set.acceptedAt = now;
        } else if (!order.acceptedAt && FEE_DUE_STATUSES.includes(status)) {
          const confirmedAt = order.statusHistory.find(
            (h) => h.status === BusinessOrderStatus.CONFIRMED,
          )?.at;
          $set.acceptedAt = confirmedAt ?? now;
        }
        // Conditional on the current status so two clicks can't skip a step.
        const updated = await this.orderModel.updateOne(
          { _id: order._id, status: order.status },
          {
            $set,
            $push: { statusHistory: { status, at: now } },
          },
          { session },
        );
        if (updated.modifiedCount !== 1) {
          throw new BadRequestException('Order status changed meanwhile, refresh and retry');
        }
        if (status === BusinessOrderStatus.DELIVERED) {
          // When every business in the checkout has delivered, the checkout is
          // complete and the COD payment is collected.
          const remaining = await this.orderModel.countDocuments(
            { checkoutId: order.checkoutId, status: { $ne: BusinessOrderStatus.DELIVERED } },
            { session },
          );
          if (remaining === 0) {
            await this.checkoutModel.updateOne(
              { _id: order.checkoutId },
              { $set: { status: CheckoutStatus.COMPLETED } },
              { session },
            );
            await this.paymentModel.updateOne(
              { checkoutId: order.checkoutId },
              { $set: { status: PaymentStatus.PAID } },
              { session },
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }
    return this.getOne(id, partnerId);
  }

  async analytics(partnerId: string, businessId: string, days = 30) {
    const business = await this.businessesService.assertOwnedBy(
      businessId,
      partnerId,
    );
    const span = Math.min(Math.max(Number(days) || 30, 7), 365);
    const match = {
      businessId: new Types.ObjectId(businessId),
      partnerId: new Types.ObjectId(partnerId),
      status: { $ne: BusinessOrderStatus.CANCELLED },
    };
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (span - 1));

    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                ordersCount: { $sum: 1 },
                itemsOrdered: { $sum: '$itemsCount' },
                itemsSold: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, '$itemsCount', 0] },
                },
                revenue: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, '$subtotal', 0] },
                },
                deliveredCost: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, '$costTotal', 0] },
                },
                deliveryFeesCollected: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, '$deliveryFee', 0] },
                },
                platformFee: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $in: ['$status', FEE_DUE_STATUSES] },
                          {
                            $gte: [
                              { $ifNull: ['$acceptedAt', '$updatedAt'] },
                              since,
                            ],
                          },
                        ],
                      },
                      { $ifNull: ['$platformFee', 0] },
                      0,
                    ],
                  },
                },
                pendingRevenue: {
                  $sum: { $cond: [{ $in: ['$status', OPEN_STATUSES] }, '$subtotal', 0] },
                },
                deliveredOrders: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, 1, 0] },
                },
                openOrders: { $sum: { $cond: [{ $in: ['$status', OPEN_STATUSES] }, 1, 0] } },
              },
            },
          ],
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
          salesByDay: [
            { $match: { createdAt: { $gte: since } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Karachi' } },
                orders: { $sum: 1 },
                items: { $sum: '$itemsCount' },
                sales: { $sum: '$subtotal' },
                delivered: {
                  $sum: { $cond: [{ $eq: ['$status', BusinessOrderStatus.DELIVERED] }, '$subtotal', 0] },
                },
              },
            },
            { $sort: { _id: 1 } },
          ],
          topProducts: [
            { $unwind: '$items' },
            {
              $group: {
                _id: '$items.productId',
                name: { $last: '$items.name' },
                image: { $last: '$items.image' },
                qty: { $sum: '$items.qty' },
                sales: { $sum: '$items.lineTotal' },
                profit: { $sum: { $subtract: ['$items.lineTotal', '$items.lineCost'] } },
              },
            },
            { $sort: { qty: -1, sales: -1 } },
            { $limit: 5 },
          ],
          customers: [
            { $group: { _id: '$customerId', orders: { $sum: 1 } } },
            {
              $group: {
                _id: null,
                uniqueCustomers: { $sum: 1 },
                repeatCustomers: { $sum: { $cond: [{ $gte: ['$orders', 2] }, 1, 0] } },
              },
            },
          ],
        },
      },
    ];

    const [result] = await this.orderModel.aggregate<{
      totals: Record<string, number>[];
      byStatus: { _id: string; count: number }[];
      salesByDay: { _id: string; orders: number; items: number; sales: number; delivered: number }[];
      topProducts: { _id: Types.ObjectId; name: string; image?: string; qty: number; sales: number; profit: number }[];
      customers: { uniqueCustomers: number; repeatCustomers: number }[];
    }>(pipeline);

    const t = result?.totals[0] ?? {};
    const revenue = t.revenue ?? 0;
    // Fill missing days so the chart has a continuous x-axis.
    const byDay = new Map((result?.salesByDay ?? []).map((d) => [d._id, d]));
    const salesByDay = Array.from({ length: span }, (_, i) => {
      const date = new Date(since.getTime() + i * 86_400_000);
      const key = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
      const d = byDay.get(key);
      return {
        date: key,
        orders: d?.orders ?? 0,
        items: d?.items ?? 0,
        sales: d?.sales ?? 0,
        delivered: d?.delivered ?? 0,
      };
    });

    const [clickAgg, unpaidAgg] = await Promise.all([
      this.productModel
        .aggregate<{ totalClicks: number }>([
          {
            $match: {
              businessId: new Types.ObjectId(businessId),
              isDeleted: false,
            },
          },
          { $group: { _id: null, totalClicks: { $sum: '$clickCount' } } },
        ])
        .exec(),
      this.invoiceModel
        .aggregate<{ unpaidTotal: number; unpaidCount: number }>([
          {
            $match: {
              businessId: new Types.ObjectId(businessId),
              status: { $in: [InvoiceStatus.OPEN, InvoiceStatus.OVERDUE] },
            },
          },
          {
            $group: {
              _id: null,
              unpaidTotal: { $sum: '$platformFeeTotal' },
              unpaidCount: { $sum: 1 },
            },
          },
        ])
        .exec(),
    ]);

    const platformFee = t.platformFee ?? 0;
    const unpaid = unpaidAgg[0];

    return {
      businessId,
      days: span,
      ordersCount: t.ordersCount ?? 0,
      openOrders: t.openOrders ?? 0,
      deliveredOrders: t.deliveredOrders ?? 0,
      itemsOrdered: t.itemsOrdered ?? 0,
      itemsSold: t.itemsSold ?? 0,
      revenue,
      pendingRevenue: t.pendingRevenue ?? 0,
      profit: revenue - (t.deliveredCost ?? 0),
      deliveryFeesCollected: t.deliveryFeesCollected ?? 0,
      commissionPercent:
        business.commissionPercent == null
          ? null
          : Number(business.commissionPercent),
      platformFee,
      unpaidInvoiceTotal: unpaid?.unpaidTotal ?? 0,
      unpaidInvoiceCount: unpaid?.unpaidCount ?? 0,
      totalClicks: clickAgg[0]?.totalClicks ?? 0,
      statusCounts: Object.fromEntries((result?.byStatus ?? []).map((s) => [s._id, s.count])),
      salesByDay,
      topProducts: (result?.topProducts ?? []).map((p) => ({
        productId: String(p._id),
        name: p.name,
        image: p.image ?? null,
        qty: p.qty,
        sales: p.sales,
        profit: p.profit,
      })),
      uniqueCustomers: result?.customers[0]?.uniqueCustomers ?? 0,
      repeatCustomers: result?.customers[0]?.repeatCustomers ?? 0,
    };
  }
}
