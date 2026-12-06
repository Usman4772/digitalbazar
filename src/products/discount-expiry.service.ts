import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  computeSellingPrice,
  deriveProductSummary,
} from './product-pricing.js';
import {
  DiscountType,
  Product,
  ProductDocument,
} from './schemas/product.schema.js';

/**
 * Clears expired timed discounts every minute and keeps hasDiscount / prices
 * in sync so sales feeds stay accurate without a queue.
 */
@Injectable()
export class DiscountExpiryService {
  private readonly logger = new Logger(DiscountExpiryService.name);
  private running = false;

  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async expireDiscounts() {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      const products = await this.productModel
        .find({
          isDeleted: false,
          'colorVariants.discountEndsAt': { $lte: now },
          'colorVariants.discountType': { $ne: DiscountType.NONE },
        })
        .exec();

      if (!products.length) return;

      let cleared = 0;
      for (const product of products) {
        let changed = false;
        for (const variant of product.colorVariants) {
          const endsAt = variant.discountEndsAt;
          if (
            variant.discountType === DiscountType.NONE ||
            !endsAt ||
            endsAt.getTime() > now.getTime()
          ) {
            continue;
          }
          variant.discountType = DiscountType.NONE;
          variant.discountValue = 0;
          variant.discountEndsAt = null;
          variant.sellingPrice = computeSellingPrice(
            variant.price,
            DiscountType.NONE,
            0,
            null,
            now,
          );
          changed = true;
          cleared += 1;
        }
        if (!changed) continue;

        const summary = deriveProductSummary(
          product.colorVariants.map((v) => ({
            price: v.price,
            sellingPrice: v.sellingPrice,
            discountType: v.discountType,
            discountEndsAt: v.discountEndsAt,
            sizes: v.sizes,
          })),
          now,
        );
        product.minPrice = summary.minPrice;
        product.maxPrice = summary.maxPrice;
        product.totalStock = summary.totalStock;
        product.stockStatus = summary.stockStatus;
        product.hasDiscount = summary.hasDiscount;
        await product.save();
      }

      if (cleared > 0) {
        this.logger.log(`Cleared ${cleared} expired discount(s)`);
      }
    } catch (err) {
      this.logger.error(
        'Failed to expire discounts',
        err instanceof Error ? err.stack : String(err),
      );
    } finally {
      this.running = false;
    }
  }
}
