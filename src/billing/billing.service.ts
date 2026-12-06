import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  Business,
  BusinessDocument,
  BusinessStatus,
} from '../businesses/schemas/business.schema.js';
import {
  BusinessOrder,
  BusinessOrderDocument,
  BusinessOrderStatus,
  FEE_DUE_STATUSES,
} from '../orders/schemas/business-order.schema.js';
import {
  monthBounds,
  monthPeriodKey,
  resolveCommissionPercent,
} from './platform-fee.js';

/** Fee is due from accept onward; legacy delivered rows used updatedAt. */
function feeDueInRangeMatch(start: Date, end: Date) {
  return {
    status: { $in: FEE_DUE_STATUSES },
    $or: [
      { acceptedAt: { $gte: start, $lt: end } },
      {
        acceptedAt: null,
        status: BusinessOrderStatus.DELIVERED,
        updatedAt: { $gte: start, $lt: end },
      },
    ],
  };
}
import {
  Invoice,
  InvoiceDocument,
  InvoiceStatus,
} from './schemas/invoice.schema.js';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  private generating = false;

  constructor(
    @InjectModel(Invoice.name)
    private readonly invoiceModel: Model<InvoiceDocument>,
    @InjectModel(BusinessOrder.name)
    private readonly orderModel: Model<BusinessOrderDocument>,
    @InjectModel(Business.name)
    private readonly businessModel: Model<BusinessDocument>,
  ) {}

  /** 1st of each month at 00:15 Asia/Karachi — invoice previous month. */
  @Cron('15 0 1 * *', { timeZone: 'Asia/Karachi' })
  async cronGeneratePreviousMonth() {
    if (this.generating) return;
    this.generating = true;
    try {
      const previous = this.shiftPeriod(monthPeriodKey(new Date()), -1);
      const result = await this.generateForPeriod(previous);
      this.logger.log(
        `Invoices for ${previous}: created ${result.created}, updated ${result.updated}, skipped ${result.skipped}`,
      );
    } catch (err) {
      this.logger.error(
        'Monthly invoice generation failed',
        err instanceof Error ? err.stack : String(err),
      );
    } finally {
      this.generating = false;
    }
  }

  private shiftPeriod(periodKey: string, deltaMonths: number) {
    const [y, m] = periodKey.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }

  async generateForPeriod(periodKey: string) {
    const key = periodKey.trim();
    if (!/^\d{4}-\d{2}$/.test(key)) {
      throw new BadRequestException('periodKey must be YYYY-MM');
    }
    const { start, end } = monthBounds(key);

    const businesses = await this.businessModel
      .find({
        status: {
          $in: [BusinessStatus.APPROVED, BusinessStatus.SUSPENDED],
        },
      })
      .select('_id partnerId commissionPercent')
      .lean()
      .exec();

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const business of businesses) {
      const [agg] = await this.orderModel
        .aggregate<{
          orderCount: number;
          orderSubtotal: number;
          platformFeeTotal: number;
        }>([
          {
            $match: {
              businessId: business._id,
              ...feeDueInRangeMatch(start, end),
            },
          },
          {
            $group: {
              _id: null,
              orderCount: { $sum: 1 },
              orderSubtotal: { $sum: '$subtotal' },
              platformFeeTotal: {
                $sum: { $ifNull: ['$platformFee', 0] },
              },
            },
          },
        ])
        .exec();

      const orderCount = agg?.orderCount ?? 0;
      const orderSubtotal = agg?.orderSubtotal ?? 0;
      const platformFeeTotal = agg?.platformFeeTotal ?? 0;

      if (orderCount === 0 || platformFeeTotal <= 0) {
        skipped += 1;
        continue;
      }

      const commissionPercent = resolveCommissionPercent(
        business.commissionPercent,
      );

      const existing = await this.invoiceModel
        .findOne({ businessId: business._id, periodKey: key })
        .exec();

      if (existing) {
        if (existing.status === InvoiceStatus.PAID) {
          skipped += 1;
          continue;
        }
        existing.orderCount = orderCount;
        existing.orderSubtotal = orderSubtotal;
        existing.platformFeeTotal = platformFeeTotal;
        existing.commissionPercent = commissionPercent;
        existing.periodStart = start;
        existing.periodEnd = end;
        existing.generatedAt = new Date();
        await existing.save();
        updated += 1;
        continue;
      }

      await this.invoiceModel.create({
        businessId: business._id,
        partnerId: business.partnerId,
        periodKey: key,
        periodStart: start,
        periodEnd: end,
        orderCount,
        orderSubtotal,
        commissionPercent,
        platformFeeTotal,
        status: InvoiceStatus.OPEN,
        paidAt: null,
        generatedAt: new Date(),
      });
      created += 1;
    }

    return { periodKey: key, created, updated, skipped };
  }

  async listInvoices(query: {
    status?: string;
    periodKey?: string;
    businessId?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const filter: Record<string, unknown> = {};
    if (query.status) {
      if (!Object.values(InvoiceStatus).includes(query.status as InvoiceStatus)) {
        throw new BadRequestException('Unknown invoice status');
      }
      filter.status = query.status;
    }
    if (query.periodKey) {
      if (!/^\d{4}-\d{2}$/.test(query.periodKey)) {
        throw new BadRequestException('periodKey must be YYYY-MM');
      }
      filter.periodKey = query.periodKey;
    }
    if (query.businessId) {
      if (!isValidObjectId(query.businessId)) {
        throw new BadRequestException('Invalid business id');
      }
      filter.businessId = new Types.ObjectId(query.businessId);
    }

    const limit = Math.min(Math.max(Number(query.limit) || 6, 1), 100);
    const page = Math.max(Number(query.page) || 1, 1);
    const q = query.q?.trim().toLowerCase();

    // Search spans populated partner/shop fields, so filter after load then page.
    if (q) {
      const invoices = await this.invoiceModel
        .find(filter)
        .sort({ periodKey: -1, createdAt: -1 })
        .populate('businessId', 'name slug city logoUrl status commissionPercent')
        .populate('partnerId', 'name phone')
        .lean()
        .exec();
      const mapped = invoices
        .map((inv) => this.toInvoiceView(inv as unknown as Record<string, unknown>))
        .filter(
          (inv) =>
            inv.business?.name.toLowerCase().includes(q) ||
            inv.partner?.name.toLowerCase().includes(q) ||
            inv.partner?.phone.includes(q) ||
            inv.periodKey.includes(q),
        );
      const total = mapped.length;
      const items = mapped.slice((page - 1) * limit, page * limit);
      return {
        items,
        page,
        limit,
        total,
        hasMore: (page - 1) * limit + items.length < total,
      };
    }

    const [invoices, total] = await Promise.all([
      this.invoiceModel
        .find(filter)
        .sort({ periodKey: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('businessId', 'name slug city logoUrl status commissionPercent')
        .populate('partnerId', 'name phone')
        .lean()
        .exec(),
      this.invoiceModel.countDocuments(filter),
    ]);

    const items = invoices.map((inv) =>
      this.toInvoiceView(inv as unknown as Record<string, unknown>),
    );
    return {
      items,
      page,
      limit,
      total,
      hasMore: (page - 1) * limit + items.length < total,
    };
  }

  async markPaid(id: string) {
    const invoice = await this.findInvoice(id);
    invoice.status = InvoiceStatus.PAID;
    invoice.paidAt = new Date();
    await invoice.save();
    return this.getOne(id);
  }

  async markUnpaid(id: string) {
    const invoice = await this.findInvoice(id);
    invoice.status = InvoiceStatus.OPEN;
    invoice.paidAt = null;
    await invoice.save();
    return this.getOne(id);
  }

  async getOne(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Invoice not found');
    const invoice = await this.invoiceModel
      .findById(id)
      .populate('businessId', 'name slug city logoUrl status commissionPercent')
      .populate('partnerId', 'name phone')
      .lean()
      .exec();
    if (!invoice) throw new NotFoundException('Invoice not found');
    return this.toInvoiceView(invoice as unknown as Record<string, unknown>);
  }

  async unpaidTotalsByBusiness(businessIds?: string[]) {
    const match: Record<string, unknown> = {
      status: { $in: [InvoiceStatus.OPEN, InvoiceStatus.OVERDUE] },
    };
    if (businessIds?.length) {
      match.businessId = {
        $in: businessIds.map((id) => new Types.ObjectId(id)),
      };
    }
    const rows = await this.invoiceModel
      .aggregate<{
        _id: Types.ObjectId;
        unpaidTotal: number;
        unpaidCount: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: '$businessId',
            unpaidTotal: { $sum: '$platformFeeTotal' },
            unpaidCount: { $sum: 1 },
          },
        },
      ])
      .exec();
    return new Map(
      rows.map((r) => [
        String(r._id),
        { unpaidTotal: r.unpaidTotal, unpaidCount: r.unpaidCount },
      ]),
    );
  }

  async overview(days = 30) {
    const span = Math.min(Math.max(Number(days) || 30, 7), 365);
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (span - 1));

    const [orderAgg, invoiceAgg, shops] = await Promise.all([
      this.orderModel
        .aggregate<{
          ordersBooked: number;
          gmv: number;
          platformEarnings: number;
          deliveredOrders: number;
        }>([
          {
            $match: {
              createdAt: { $gte: since },
              status: { $ne: BusinessOrderStatus.CANCELLED },
            },
          },
          {
            $group: {
              _id: null,
              ordersBooked: { $sum: 1 },
              gmv: {
                $sum: {
                  $cond: [
                    { $eq: ['$status', BusinessOrderStatus.DELIVERED] },
                    '$subtotal',
                    0,
                  ],
                },
              },
              platformEarnings: {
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
              deliveredOrders: {
                $sum: {
                  $cond: [
                    { $eq: ['$status', BusinessOrderStatus.DELIVERED] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ])
        .exec(),
      this.invoiceModel
        .aggregate<{ receivable: number; unpaidCount: number }>([
          {
            $match: {
              status: { $in: [InvoiceStatus.OPEN, InvoiceStatus.OVERDUE] },
            },
          },
          {
            $group: {
              _id: null,
              receivable: { $sum: '$platformFeeTotal' },
              unpaidCount: { $sum: 1 },
            },
          },
        ])
        .exec(),
      this.businessModel
        .aggregate<{ _id: string; count: number }>([
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ])
        .exec(),
    ]);

    const o = orderAgg[0] ?? {
      ordersBooked: 0,
      gmv: 0,
      platformEarnings: 0,
      deliveredOrders: 0,
    };
    const inv = invoiceAgg[0] ?? { receivable: 0, unpaidCount: 0 };

    return {
      days: span,
      ordersBooked: o.ordersBooked,
      deliveredOrders: o.deliveredOrders,
      partnerGmv: o.gmv,
      platformEarnings: o.platformEarnings,
      amountReceivable: inv.receivable,
      unpaidInvoiceCount: inv.unpaidCount,
      shopCounts: Object.fromEntries(shops.map((s) => [s._id, s.count])),
    };
  }

  async platformFeesByBusiness(
    since: Date,
    until: Date = new Date(),
  ): Promise<Map<string, number>> {
    const rows = await this.orderModel
      .aggregate<{ _id: Types.ObjectId; platformFee: number }>([
        {
          $match: feeDueInRangeMatch(since, until),
        },
        {
          $group: {
            _id: '$businessId',
            platformFee: { $sum: { $ifNull: ['$platformFee', 0] } },
          },
        },
      ])
      .exec();
    return new Map(rows.map((r) => [String(r._id), r.platformFee]));
  }

  private async findInvoice(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Invoice not found');
    const invoice = await this.invoiceModel.findById(id).exec();
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  private toInvoiceView(inv: Record<string, unknown>) {
    const business = inv.businessId as
      | {
          _id: Types.ObjectId;
          name: string;
          slug: string;
          city: string;
          logoUrl?: string;
          status: string;
          commissionPercent?: number | null;
        }
      | Types.ObjectId
      | null;
    const partner = inv.partnerId as
      | { _id: Types.ObjectId; name: string; phone: string }
      | Types.ObjectId
      | null;

    const businessPopulated =
      business && typeof business === 'object' && 'name' in business
        ? {
            id: String(business._id),
            name: business.name,
            slug: business.slug,
            city: business.city,
            logoUrl: business.logoUrl,
            status: business.status,
            commissionPercent:
              business.commissionPercent == null
                ? null
                : Number(business.commissionPercent),
          }
        : null;
    const partnerPopulated =
      partner && typeof partner === 'object' && 'name' in partner
        ? {
            id: String(partner._id),
            name: partner.name,
            phone: partner.phone,
          }
        : null;

    return {
      id: String(inv._id),
      periodKey: inv.periodKey as string,
      periodStart: inv.periodStart as Date,
      periodEnd: inv.periodEnd as Date,
      orderCount: inv.orderCount as number,
      orderSubtotal: inv.orderSubtotal as number,
      commissionPercent: inv.commissionPercent as number,
      platformFeeTotal: inv.platformFeeTotal as number,
      status: inv.status as InvoiceStatus,
      paidAt: (inv.paidAt as Date | null) ?? null,
      generatedAt: inv.generatedAt as Date,
      createdAt: inv.createdAt as Date | undefined,
      business: businessPopulated,
      partner: partnerPopulated,
      businessId:
        businessPopulated?.id ??
        (business ? String((business as Types.ObjectId)._id ?? business) : null),
      partnerId:
        partnerPopulated?.id ??
        (partner ? String((partner as Types.ObjectId)._id ?? partner) : null),
    };
  }
}
