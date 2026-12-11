import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  Business,
  BusinessDocument,
  BusinessStatus,
} from '../businesses/schemas/business.schema.js';
import { CategoriesService } from '../categories/categories.service.js';
import {
  Product,
  ProductDocument,
} from '../products/schemas/product.schema.js';
import { effectiveSellingPrice } from '../products/product-pricing.js';
import { findVariant } from '../products/product-variants.js';
import { hashIp } from './click-ip.js';
import {
  parseExcludeIds,
  shuffle,
  toPublicProduct,
  toPublicProductDetail,
  productOptionLabel,
  type PublicBusinessCard,
} from './discovery.helpers.js';
import type { CartLineDto } from './dto/cart-validate.dto.js';
import {
  ProductClick,
  ProductClickDocument,
} from './schemas/product-click.schema.js';

@Injectable()
export class DiscoveryService {
  constructor(
    @InjectModel(Business.name)
    private readonly businessModel: Model<BusinessDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(ProductClick.name)
    private readonly productClickModel: Model<ProductClickDocument>,
    private readonly categoriesService: CategoriesService,
    private readonly config: ConfigService,
  ) {}

  private async sampleApprovedBusinesses(
    size: number,
    categoryId?: Types.ObjectId,
  ) {
    const match: Record<string, unknown> = {
      status: BusinessStatus.APPROVED,
    };
    if (categoryId) match.categoryId = categoryId;

    const sampled = await this.businessModel.aggregate([
      { $match: match },
      { $sample: { size } },
      {
        $project: {
          name: 1,
          slug: 1,
          logoUrl: 1,
          city: 1,
          description: 1,
          categoryId: 1,
          whatsappPhone: 1,
          coverUrl: 1,
        },
      },
    ]);

    return sampled as Array<{
      _id: Types.ObjectId;
      name: string;
      slug: string;
      logoUrl: string;
      city: string;
      description?: string;
      categoryId?: Types.ObjectId;
      whatsappPhone?: string;
      coverUrl?: string;
    }>;
  }

  private async productsFromBusinesses(
    businesses: Array<{
      _id: Types.ObjectId;
      name: string;
      slug: string;
      logoUrl: string;
      city: string;
    }>,
    perBusiness: number,
    excludeIds: Types.ObjectId[],
    filters?: {
      minPrice?: number;
      maxPrice?: number;
      search?: string;
      inStockOnly?: boolean;
      onSaleOnly?: boolean;
    },
  ) {
    if (!businesses.length) return [];

    const byId = new Map(businesses.map((b) => [String(b._id), b]));
    const businessIds = businesses.map((b) => b._id);

    const match: Record<string, unknown> = {
      isDeleted: false,
      businessId: { $in: businessIds },
    };
    if (excludeIds.length) match._id = { $nin: excludeIds };
    if (filters?.inStockOnly) match.totalStock = { $gt: 0 };
    if (filters?.onSaleOnly) {
      match.hasDiscount = true;
      match.colorVariants = {
        $elemMatch: {
          discountType: { $ne: 'none' },
          $or: [
            { discountEndsAt: null },
            { discountEndsAt: { $exists: false } },
            { discountEndsAt: { $gt: new Date() } },
          ],
        },
      };
    }
    if (filters?.minPrice != null || filters?.maxPrice != null) {
      const sellingPrice: Record<string, number> = {};
      if (filters.minPrice != null) sellingPrice.$gte = filters.minPrice;
      if (filters.maxPrice != null) sellingPrice.$lte = filters.maxPrice;
      match.minPrice = sellingPrice;
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim();
      match.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }

    const products = await this.productModel.aggregate([
      { $match: match },
      { $sample: { size: Math.max(perBusiness * businesses.length, 24) } },
    ]);

    const grouped = new Map<string, Record<string, unknown>[]>();
    for (const product of products as Record<string, unknown>[]) {
      const key = String(product.businessId);
      const list = grouped.get(key) ?? [];
      if (list.length < perBusiness) {
        list.push(product);
        grouped.set(key, list);
      }
    }

    const cards = [];
    for (const [businessId, list] of grouped) {
      const business = byId.get(businessId);
      if (!business) continue;
      for (const product of list) {
        cards.push(toPublicProduct(product, business));
      }
    }

    return shuffle(cards);
  }

  async reelsFeed(limit = 24, excludeIdsRaw?: string) {
    const excludeIds = parseExcludeIds(excludeIdsRaw);
    const storeCount = Math.min(12, Math.max(5, Math.ceil(limit / 3)));
    const perBusiness = Math.max(2, Math.ceil(limit / storeCount));

    const businesses = await this.sampleApprovedBusinesses(storeCount);
    const items = await this.productsFromBusinesses(
      businesses,
      perBusiness,
      excludeIds,
    );

    return {
      items: items.slice(0, limit),
      meta: {
        storeCount: businesses.length,
        requested: limit,
      },
    };
  }

  /**
   * Increment product clickCount at most once per client IP.
   * Same IP + same product → no extra count (unique product_clicks row).
   */
  async recordProductClick(id: string, ip: string | null) {
    if (!isValidObjectId(id)) throw new NotFoundException('Product not found');

    const exists = await this.productModel.exists({
      _id: id,
      isDeleted: false,
    });
    if (!exists) throw new NotFoundException('Product not found');

    if (!ip) {
      const current = await this.productModel
        .findById(id)
        .select('clickCount')
        .lean()
        .exec();
      return {
        ok: true as const,
        counted: false,
        clickCount: current?.clickCount ?? 0,
      };
    }

    const salt =
      this.config.get<string>('CLICK_IP_SALT') ??
      this.config.get<string>('OWNER_JWT_SECRET') ??
      'sabaikjaga-click-salt';
    const ipHash = hashIp(ip, salt);
    const productId = new Types.ObjectId(id);

    try {
      await this.productClickModel.create({ productId, ipHash });
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? (err as { code?: number }).code
          : undefined;
      if (code === 11000) {
        const current = await this.productModel
          .findById(id)
          .select('clickCount')
          .lean()
          .exec();
        return {
          ok: true as const,
          counted: false,
          clickCount: current?.clickCount ?? 0,
        };
      }
      throw err;
    }

    const updated = await this.productModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { $inc: { clickCount: 1 } },
        { returnDocument: 'after', projection: { clickCount: 1 } },
      )
      .lean()
      .exec();

    return {
      ok: true as const,
      counted: true,
      clickCount: updated?.clickCount ?? 0,
    };
  }

  private async resolveShoppingBusinesses(filters: {
    category?: string;
    city?: string;
    shop?: string;
  }) {
    if (filters.shop?.trim()) {
      const shop = await this.businessModel
        .findOne({
          slug: filters.shop.trim().toLowerCase(),
          status: BusinessStatus.APPROVED,
        })
        .select('_id name slug logoUrl city')
        .lean()
        .exec();
      return shop ? [shop] : [];
    }

    const match: Record<string, unknown> = {
      status: BusinessStatus.APPROVED,
    };
    if (filters.category?.trim()) {
      const category = await this.categoriesService.findBySlug(
        filters.category.trim(),
      );
      if (!category) throw new NotFoundException('Category not found');
      match.categoryId = category._id;
    }
    if (filters.city?.trim()) {
      match.city = {
        $regex: `^${filters.city.trim()}$`,
        $options: 'i',
      };
    }

    return this.businessModel
      .find(match)
      .select('_id name slug logoUrl city')
      .lean()
      .exec();
  }

  private buildProductMatch(
    businessIds: Types.ObjectId[],
    filters: {
      minPrice?: number;
      maxPrice?: number;
      search?: string;
      inStockOnly?: boolean;
      onSaleOnly?: boolean;
    },
    excludeIds: Types.ObjectId[],
  ) {
    const match: Record<string, unknown> = {
      isDeleted: false,
      businessId: { $in: businessIds },
    };
    if (filters.inStockOnly !== false) match.totalStock = { $gt: 0 };
    if (filters.onSaleOnly) {
      match.hasDiscount = true;
      match.colorVariants = {
        $elemMatch: {
          discountType: { $ne: 'none' },
          $or: [
            { discountEndsAt: null },
            { discountEndsAt: { $exists: false } },
            { discountEndsAt: { $gt: new Date() } },
          ],
        },
      };
    }
    if (excludeIds.length) match._id = { $nin: excludeIds };
    if (filters.minPrice != null || filters.maxPrice != null) {
      const sellingPrice: Record<string, number> = {};
      if (filters.minPrice != null) sellingPrice.$gte = filters.minPrice;
      if (filters.maxPrice != null) sellingPrice.$lte = filters.maxPrice;
      match.minPrice = sellingPrice;
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      match.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }
    return match;
  }

  private diversifyByShop<T extends { business: { id: string } }>(
    items: T[],
    maxPerShop: number,
  ): T[] {
    const counts = new Map<string, number>();
    const out: T[] = [];
    for (const item of items) {
      const key = item.business.id;
      const used = counts.get(key) ?? 0;
      if (used >= maxPerShop) continue;
      counts.set(key, used + 1);
      out.push(item);
    }
    return out;
  }

  /** One-shot style backfill for products created before hasDiscount existed. */
  private async backfillMissingHasDiscount() {
    const rows = await this.productModel
      .find({ isDeleted: false, hasDiscount: { $exists: false } })
      .select('_id colorVariants')
      .limit(300)
      .lean()
      .exec();
    if (!rows.length) return;
    await Promise.all(
      rows.map((row) => {
        const variants =
          (row.colorVariants as Array<{
            price?: number;
            sellingPrice?: number;
          }>) ?? [];
        const hasDiscount = variants.some(
          (v) =>
            typeof v.sellingPrice === 'number' &&
            typeof v.price === 'number' &&
            v.sellingPrice < v.price,
        );
        return this.productModel.updateOne(
          { _id: row._id },
          { $set: { hasDiscount } },
        );
      }),
    );
  }

  /** Marketplace sales feed — same mix as shopping, discounted products only. */
  async salesFeed(
    query: Omit<Parameters<DiscoveryService['shoppingFeed']>[0], 'onSaleOnly'>,
  ) {
    return this.shoppingFeed({ ...query, onSaleOnly: true });
  }

  /**
   * Marketplace shopping feed: mixes fair-random, fresh, and high-click
   * products (featured), or returns sorted pages for explicit sorts.
   */
  async shoppingFeed(query: {
    limit?: number;
    page?: number;
    excludeIds?: string;
    category?: string;
    city?: string;
    shop?: string;
    search?: string;
    minPrice?: number;
    maxPrice?: number;
    sort?: string;
    onSaleOnly?: boolean;
  }) {
    const limit = Math.min(Number(query.limit) || 24, 48);
    const page = Math.max(1, Number(query.page) || 1);
    const sort = query.sort || 'featured';
    const excludeIds = parseExcludeIds(query.excludeIds);
    const onSaleOnly = Boolean(query.onSaleOnly);

    if (onSaleOnly) await this.backfillMissingHasDiscount();

    const businesses = await this.resolveShoppingBusinesses({
      category: query.category,
      city: query.city,
      shop: query.shop,
    });

    if (!businesses.length) {
      return { items: [], page, hasMore: false, meta: { sort, storeCount: 0 } };
    }

    const byId = new Map(businesses.map((b) => [String(b._id), b]));
    const businessIds = businesses.map((b) => b._id as Types.ObjectId);
    const filters = {
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      search: query.search,
      inStockOnly: true,
      onSaleOnly,
    };

    if (sort !== 'featured') {
      const match = this.buildProductMatch(businessIds, filters, []);
      const sortSpec: Record<string, 1 | -1> =
        sort === 'low'
          ? { minPrice: 1 }
          : sort === 'high'
            ? { minPrice: -1 }
            : sort === 'name'
              ? { name: 1 }
              : sort === 'popular'
                ? { clickCount: -1, createdAt: -1 }
                : { createdAt: -1 };

      const skip = (page - 1) * limit;
      const products = await this.productModel
        .find(match)
        .sort(sortSpec)
        .skip(skip)
        .limit(limit + 1)
        .lean()
        .exec();

      const hasMore = products.length > limit;
      const items = products.slice(0, limit).map((product) => {
        const business = byId.get(String(product.businessId))!;
        return toPublicProduct(
          product as unknown as Record<string, unknown>,
          business,
        );
      });

      return {
        items,
        page,
        hasMore,
        meta: { sort, storeCount: businesses.length },
      };
    }

    // Featured mix: ~55% random discovery, ~25% fresh, ~20% popular (clicks).
    const randomTarget = Math.max(8, Math.round(limit * 0.55));
    const freshTarget = Math.max(3, Math.round(limit * 0.25));
    const popularTarget = Math.max(2, limit - randomTarget - freshTarget);
    const maxPerShop =
      businesses.length >= 10 ? 2 : businesses.length >= 5 ? 3 : Infinity;

    const storeCount = Math.min(
      businesses.length,
      Math.min(14, Math.max(5, Math.ceil(randomTarget / 2))),
    );
    const sampled =
      businesses.length <= storeCount
        ? shuffle([...businesses])
        : shuffle([...businesses]).slice(0, storeCount);

    const [randomItems, freshRows, popularRows] = await Promise.all([
      this.productsFromBusinesses(
        sampled,
        Math.max(1, Math.ceil(randomTarget / Math.max(sampled.length, 1))),
        excludeIds,
        {
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
          search: filters.search,
          inStockOnly: true,
          onSaleOnly,
        },
      ),
      this.productModel
        .find(this.buildProductMatch(businessIds, filters, excludeIds))
        .sort({ createdAt: -1 })
        .limit(Math.max(freshTarget * 3, 24))
        .lean()
        .exec(),
      this.productModel
        .find({
          ...this.buildProductMatch(businessIds, filters, excludeIds),
          clickCount: { $gt: 0 },
        })
        .sort({ clickCount: -1, createdAt: -1 })
        .limit(Math.max(popularTarget * 4, 24))
        .lean()
        .exec(),
    ]);

    const toCard = (product: Record<string, unknown>) => {
      const business = byId.get(String(product.businessId));
      if (!business) return null;
      return toPublicProduct(product, business);
    };

    const seen = new Set(excludeIds.map(String));
    const takeUnique = (
      source: ReturnType<typeof toPublicProduct>[],
      n: number,
    ) => {
      const out: typeof source = [];
      for (const item of source) {
        if (out.length >= n) break;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(item);
      }
      return out;
    };

    const freshCards = shuffle(
      freshRows
        .map((row) => toCard(row as unknown as Record<string, unknown>))
        .filter(Boolean) as ReturnType<typeof toPublicProduct>[],
    );
    const popularCards = shuffle(
      popularRows
        .map((row) => toCard(row as unknown as Record<string, unknown>))
        .filter(Boolean) as ReturnType<typeof toPublicProduct>[],
    );

    let picked = [
      ...takeUnique(shuffle(randomItems), randomTarget),
      ...takeUnique(freshCards, freshTarget),
      ...takeUnique(popularCards, popularTarget),
    ];

    // Fallback fill from remaining random/fresh/popular if a pool was thin.
    const leftovers = shuffle([
      ...randomItems,
      ...freshCards,
      ...popularCards,
    ]);
    picked = [
      ...picked,
      ...takeUnique(leftovers, limit - picked.length),
    ];

    const diversified = this.diversifyByShop(picked, maxPerShop);
    // If diversification cut too deep (few shops), relax and refill.
    let items = diversified;
    if (items.length < Math.min(limit, 8)) {
      items = [...items, ...takeUnique(leftovers, limit - items.length)];
    }

    items = shuffle(items).slice(0, limit);

    return {
      items,
      page,
      hasMore: items.length >= Math.min(limit, 8),
      meta: {
        sort: 'featured',
        storeCount: businesses.length,
        pools: {
          random: randomTarget,
          fresh: freshTarget,
          popular: popularTarget,
        },
      },
    };
  }

  async categoryFeed(
    slug: string,
    query: {
      limit?: number;
      excludeIds?: string;
      minPrice?: number;
      maxPrice?: number;
      search?: string;
      sort?: string;
      page?: number;
    },
  ) {
    const category = await this.categoriesService.findBySlug(slug);
    if (!category) throw new NotFoundException('Category not found');

    const limit = Math.min(Number(query.limit) || 24, 48);
    const sort = query.sort || 'featured';
    const page = Math.max(1, Number(query.page) || 1);

    const categoryId = category._id as Types.ObjectId;
    const excludeIds = parseExcludeIds(query.excludeIds);

    if (sort === 'featured') {
      const storeCount = Math.min(12, Math.max(5, Math.ceil(limit / 3)));
      const perBusiness = Math.max(2, Math.ceil(limit / storeCount));
      const businesses = await this.sampleApprovedBusinesses(
        storeCount,
        categoryId,
      );
      const items = await this.productsFromBusinesses(
        businesses,
        perBusiness,
        excludeIds,
        {
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          search: query.search,
        },
      );
      return {
        category: {
          id: String(category._id),
          name: category.name,
          slug: category.slug,
        },
        items: items.slice(0, limit),
        page,
        hasMore: items.length >= Math.min(limit, 8),
      };
    }

    const businesses = await this.businessModel
      .find({ status: BusinessStatus.APPROVED, categoryId })
      .select('_id name slug logoUrl city')
      .lean()
      .exec();

    if (!businesses.length) {
      return {
        category: {
          id: String(category._id),
          name: category.name,
          slug: category.slug,
        },
        items: [],
        page,
        hasMore: false,
      };
    }

    const match: Record<string, unknown> = {
      isDeleted: false,
      businessId: { $in: businesses.map((b) => b._id) },
    };
    if (query.minPrice != null || query.maxPrice != null) {
      const sellingPrice: Record<string, number> = {};
      if (query.minPrice != null) sellingPrice.$gte = query.minPrice;
      if (query.maxPrice != null) sellingPrice.$lte = query.maxPrice;
      match.minPrice = sellingPrice;
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      match.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }

    const sortSpec: Record<string, 1 | -1> =
      sort === 'low'
        ? { minPrice: 1 }
        : sort === 'high'
          ? { minPrice: -1 }
          : sort === 'name'
            ? { name: 1 }
            : { createdAt: -1 };

    const skip = (page - 1) * limit;
    const products = await this.productModel
      .find(match)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit + 1)
      .lean()
      .exec();

    const hasMore = products.length > limit;
    const pageItems = products.slice(0, limit);
    const byId = new Map(businesses.map((b) => [String(b._id), b]));

    const items = pageItems
      .map((product) => {
        const business = byId.get(String(product.businessId));
        if (!business) return null;
        return toPublicProduct(product as unknown as Record<string, unknown>, business);
      })
      .filter(Boolean);

    return {
      category: {
        id: String(category._id),
        name: category.name,
        slug: category.slug,
      },
      items,
      page,
      hasMore,
    };
  }

  async listShops(query: {
    category?: string;
    city?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(Number(query.limit) || 20, 50);
    const match: Record<string, unknown> = {
      status: BusinessStatus.APPROVED,
    };

    if (query.category) {
      const category = await this.categoriesService.findBySlug(query.category);
      if (!category) throw new NotFoundException('Category not found');
      match.categoryId = category._id;
    }
    if (query.city?.trim()) {
      match.city = { $regex: `^${query.city.trim()}$`, $options: 'i' };
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      match.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      this.businessModel
        .find(match)
        .populate('categoryId', 'name slug')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      this.businessModel.countDocuments(match),
    ]);

    const businessIds = rows.map((row) => row._id);
    const counts =
      businessIds.length === 0
        ? []
        : await this.productModel.aggregate<{ _id: Types.ObjectId; count: number }>([
            {
              $match: {
                businessId: { $in: businessIds },
                isDeleted: false,
              },
            },
            { $group: { _id: '$businessId', count: { $sum: 1 } } },
          ]);
    const countByBusiness = new Map(
      counts.map((row) => [String(row._id), row.count]),
    );

    const items = rows.map((row) => {
      const category = row.categoryId as unknown as {
        _id: Types.ObjectId;
        name: string;
        slug: string;
      } | null;
      return {
        id: String(row._id),
        name: row.name,
        slug: row.slug,
        logoUrl: row.logoUrl,
        city: row.city,
        description: row.description,
        address: row.address,
        location: row.location,
        coverUrl: row.coverUrl,
        deliveryFee: row.deliveryFee ?? 0,
        productCount: countByBusiness.get(String(row._id)) ?? 0,
        category: category
          ? {
              id: String(category._id),
              name: category.name,
              slug: category.slug,
            }
          : null,
      };
    });

    return {
      items,
      page,
      limit,
      total,
      hasMore: skip + items.length < total,
    };
  }

  async shopDetail(slug: string) {
    const shop = await this.businessModel
      .findOne({ slug: slug.toLowerCase(), status: BusinessStatus.APPROVED })
      .populate('categoryId', 'name slug')
      .lean()
      .exec();

    if (!shop) throw new NotFoundException('Business not found');

    const category = shop.categoryId as unknown as {
      _id: Types.ObjectId;
      name: string;
      slug: string;
    } | null;

    const productCount = await this.productModel.countDocuments({
      businessId: shop._id,
      isDeleted: false,
    });

    return {
      id: String(shop._id),
      name: shop.name,
      slug: shop.slug,
      logoUrl: shop.logoUrl,
      coverUrl: shop.coverUrl,
      city: shop.city,
      description: shop.description,
      whatsappPhone: shop.whatsappPhone,
      timing: shop.timing,
      socialLinks: shop.socialLinks ?? {},
      returnPolicy: shop.returnPolicy,
      deliveryAreas: shop.deliveryAreas ?? [],
      estimatedDelivery: shop.estimatedDelivery,
      address: shop.address,
      location: shop.location,
      deliveryFee: shop.deliveryFee ?? 0,
      category: category
        ? {
            id: String(category._id),
            name: category.name,
            slug: category.slug,
          }
        : null,
      productCount,
    };
  }

  async shopProducts(
    slug: string,
    page = 1,
    limit = 20,
    options?: { salesOnly?: boolean },
  ) {
    const shop = await this.businessModel
      .findOne({ slug: slug.toLowerCase(), status: BusinessStatus.APPROVED })
      .select('_id name slug logoUrl city')
      .lean()
      .exec();
    if (!shop) throw new NotFoundException('Business not found');

    if (options?.salesOnly) await this.backfillMissingHasDiscount();

    const safeLimit = Math.min(Number(limit) || 20, 50);
    const safePage = Math.max(1, Number(page) || 1);
    const skip = (safePage - 1) * safeLimit;
    const match: Record<string, unknown> = {
      businessId: shop._id,
      isDeleted: false,
    };
    if (options?.salesOnly) {
      match.hasDiscount = true;
      match.colorVariants = {
        $elemMatch: {
          discountType: { $ne: 'none' },
          $or: [
            { discountEndsAt: null },
            { discountEndsAt: { $exists: false } },
            { discountEndsAt: { $gt: new Date() } },
          ],
        },
      };
    }

    const [products, total] = await Promise.all([
      this.productModel
        .find(match)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean()
        .exec(),
      this.productModel.countDocuments(match),
    ]);

    return {
      items: products.map((product) =>
        toPublicProduct(product as unknown as Record<string, unknown>, shop),
      ),
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: skip + products.length < total,
    };
  }

  async productDetail(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Product not found');
    const product = await this.productModel
      .findOne({ _id: id, isDeleted: false })
      .lean()
      .exec();
    if (!product) throw new NotFoundException('Product not found');

    const business = await this.businessModel
      .findOne({ _id: product.businessId, status: BusinessStatus.APPROVED })
      .select('_id name slug logoUrl city deliveryFee whatsappPhone estimatedDelivery returnPolicy')
      .lean()
      .exec();
    if (!business) throw new NotFoundException('Product not found');

    const related = await this.productModel
      .find({
        businessId: business._id,
        isDeleted: false,
        _id: { $ne: product._id },
      })
      .sort({ createdAt: -1 })
      .limit(8)
      .lean()
      .exec();

    const raw = product as unknown as Record<string, unknown>;
    return {
      ...toPublicProduct(raw, business),
      ...toPublicProductDetail(raw),
      business: {
        id: String(business._id),
        name: business.name,
        slug: business.slug,
        logoUrl: business.logoUrl,
        city: business.city,
        deliveryFee: business.deliveryFee ?? 0,
        whatsappPhone: business.whatsappPhone,
        estimatedDelivery: business.estimatedDelivery,
        returnPolicy: business.returnPolicy,
      },
      related: related.map((item) =>
        toPublicProduct(item as unknown as Record<string, unknown>, business),
      ),
    };
  }

  /**
   * Re-prices a client cart against the database. Never trusts client prices.
   * Lines that cannot be bought are returned with ok=false and a reason.
   */
  async validateCart(items: CartLineDto[]) {
    if (!items.length) {
      return { items: [], businesses: [], itemsCount: 0, subtotal: 0, deliveryTotal: 0, total: 0, ok: true };
    }
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await this.productModel
      .find({ _id: { $in: productIds.map((id) => new Types.ObjectId(id)) } })
      .lean()
      .exec();
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const businessIds = [...new Set(products.map((p) => String(p.businessId)))];
    const businesses = await this.businessModel
      .find({
        _id: { $in: businessIds.map((id) => new Types.ObjectId(id)) },
        status: BusinessStatus.APPROVED,
      })
      .select('_id name slug logoUrl city deliveryFee')
      .lean()
      .exec();
    const businessById = new Map(businesses.map((b) => [String(b._id), b]));

    const seen = new Set<string>();
    const lines = items.map((line) => {
      const key = `${line.productId}:${line.variantId}`;
      if (seen.has(key)) {
        throw new BadRequestException('Duplicate cart line');
      }
      seen.add(key);
      const product = productById.get(line.productId);
      const business = product ? businessById.get(String(product.businessId)) : undefined;
      const found = product && findVariant(product.colorVariants, line.variantId);
      if (!product || product.isDeleted || !business || !found) {
        return {
          productId: line.productId,
          variantId: line.variantId,
          qty: line.qty,
          ok: false,
          reason: 'unavailable' as const,
          availableStock: 0,
        };
      }
      const { colorVariant, size } = found;
      const reason =
        size.stock <= 0
          ? ('sold_out' as const)
          : size.stock < line.qty
            ? ('insufficient_stock' as const)
            : null;
      return {
        productId: line.productId,
        variantId: line.variantId,
        businessId: String(business._id),
        name: product.name,
        image: colorVariant.images[0] ?? null,
        color: colorVariant.color ?? null,
        hex: colorVariant.hex ?? null,
        size: size.size,
        optionLabel: productOptionLabel(product),
        qty: line.qty,
        listPrice: colorVariant.price,
        unitPrice: effectiveSellingPrice(colorVariant),
        lineTotal: effectiveSellingPrice(colorVariant) * line.qty,
        availableStock: size.stock,
        ok: reason === null,
        reason,
      };
    });

    const groups = new Map<string, { itemsCount: number; subtotal: number }>();
    for (const line of lines) {
      if (!line.ok || !('businessId' in line) || !line.businessId) continue;
      const g = groups.get(line.businessId) ?? { itemsCount: 0, subtotal: 0 };
      g.itemsCount += line.qty;
      g.subtotal += line.lineTotal;
      groups.set(line.businessId, g);
    }
    const businessSummaries = [...groups.entries()].map(([id, g]) => {
      const b = businessById.get(id)!;
      const deliveryFee = b.deliveryFee ?? 0;
      return {
        id,
        name: b.name,
        slug: b.slug,
        logoUrl: b.logoUrl,
        city: b.city,
        deliveryFee,
        itemsCount: g.itemsCount,
        subtotal: g.subtotal,
        total: g.subtotal + deliveryFee,
      };
    });
    const subtotal = businessSummaries.reduce((s, b) => s + b.subtotal, 0);
    const deliveryTotal = businessSummaries.reduce((s, b) => s + b.deliveryFee, 0);
    return {
      items: lines,
      businesses: businessSummaries,
      itemsCount: businessSummaries.reduce((s, b) => s + b.itemsCount, 0),
      subtotal,
      deliveryTotal,
      total: subtotal + deliveryTotal,
      ok: lines.every((l) => l.ok),
    };
  }
}
