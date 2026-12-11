import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { BusinessesService } from '../businesses/businesses.service.js';
import { CloudinaryService } from '../cloudinary/cloudinary.service.js';
import {
  ColorVariantDto,
  CreateProductDto,
} from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import {
  BusinessOrder,
  BusinessOrderDocument,
  BusinessOrderStatus,
} from '../orders/schemas/business-order.schema.js';
import {
  computeSellingPrice,
  deriveProductSummary,
  stockStatusFromTotal,
} from './product-pricing.js';
import { StockStatus } from './schemas/product.schema.js';
import {
  effectiveOptionScheme as effectiveScheme,
  inferOptionScheme,
  isSchemeAllowed,
  OPTION_SCHEMES,
  optionLabelFor,
  validateOptionRows,
  type OptionSchemeId,
} from './option-schemes.js';
import {
  DiscountType,
  Product,
  ProductDocument,
} from './schemas/product.schema.js';

export const MAX_IMAGES_PER_COLOR = 5;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];

type ExistingVariant = {
  _id: Types.ObjectId;
  color: string | null;
  images: string[];
  sizes: { _id: Types.ObjectId; size: string; stock: number }[];
};

/** Option settings resolved for a create/update. */
type OptionContext = {
  category: string | null;
  scheme: OptionSchemeId;
  customLabel: string | null;
};

type NormalizedVariant = {
  _id: Types.ObjectId;
  color: string | null;
  hex: string | null;
  images: string[];
  price: number;
  discountType: DiscountType;
  discountValue: number;
  discountEndsAt: Date | null;
  sellingPrice: number;
  costPrice: number;
  sizes: { _id: Types.ObjectId; size: string; stock: number }[];
};

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(BusinessOrder.name)
    private readonly orderModel: Model<BusinessOrderDocument>,
    private readonly businessesService: BusinessesService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  /** Groups uploaded files by `variantImages_<index>` field name. */
  private groupFiles(files: Express.Multer.File[]) {
    const byIndex = new Map<number, Express.Multer.File[]>();
    for (const file of files) {
      const match = /^variantImages_(\d+)$/.exec(file.fieldname);
      if (!match) {
        throw new BadRequestException(
          `Unexpected file field "${file.fieldname}"`,
        );
      }
      if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
        throw new BadRequestException('Images must be JPG, PNG, or WebP');
      }
      if (file.size > 5 * 1024 * 1024) {
        throw new BadRequestException('Each image must be 5MB or smaller');
      }
      const index = Number(match[1]);
      const list = byIndex.get(index) ?? [];
      list.push(file);
      byIndex.set(index, list);
    }
    return byIndex;
  }

  private async uploadImages(files: Express.Multer.File[]) {
    const uploaded = await Promise.all(
      files.map((file) =>
        this.cloudinaryService.uploadImage(file, 'product-images'),
      ),
    );
    return uploaded.map((item) => item.secure_url);
  }

  /**
   * Validates incoming color variants, keeps existing ids stable (so carts
   * keep pointing at the same variant) and uploads new images.
   */
  private async normalizeVariants(
    input: ColorVariantDto[],
    files: Express.Multer.File[],
    existing: ExistingVariant[] = [],
    scheme: OptionSchemeId = 'letter',
  ): Promise<NormalizedVariant[]> {
    if (!input?.length) {
      throw new BadRequestException('Add at least one color / variant');
    }
    if (input.length > 1 && input.some((v) => !v.color?.trim())) {
      throw new BadRequestException(
        'Every color needs a name when a product has more than one color',
      );
    }

    const seenColors = new Set<string>();
    const filesByIndex = this.groupFiles(files);
    for (const index of filesByIndex.keys()) {
      if (index >= input.length) {
        throw new BadRequestException('Image uploaded for an unknown color');
      }
    }

    const result: NormalizedVariant[] = [];
    for (const [index, variant] of input.entries()) {
      const color = variant.color?.trim() || null;
      const label = color ?? 'this product';
      if (color) {
        const key = color.toLowerCase();
        if (seenColors.has(key)) {
          throw new BadRequestException(`Duplicate color "${color}"`);
        }
        seenColors.add(key);
      }

      const previous = variant._id
        ? existing.find((v) => String(v._id) === variant._id)
        : color
          ? existing.find(
              (v) => (v.color ?? '').toLowerCase() === color.toLowerCase(),
            )
          : existing.find((v) => v.color === null);

      // Images: kept URLs must belong to this product already.
      const allowedExisting = new Set(existing.flatMap((v) => v.images));
      const kept = (variant.keepImages ?? []).filter((url) =>
        allowedExisting.has(url),
      );
      const newFiles = filesByIndex.get(index) ?? [];
      if (kept.length + newFiles.length < 1) {
        throw new BadRequestException(`Add at least 1 image for ${label}`);
      }
      if (kept.length + newFiles.length > MAX_IMAGES_PER_COLOR) {
        throw new BadRequestException(
          `Maximum ${MAX_IMAGES_PER_COLOR} images for ${label}`,
        );
      }

      // Options (sizes, ring sizes, volume, … or a single "Standard" row)
      let rows: ReturnType<typeof validateOptionRows>;
      try {
        rows = validateOptionRows(scheme, variant.sizes, label);
      } catch (err) {
        throw new BadRequestException((err as Error).message);
      }
      const sizes = rows.map((row) => {
        const previousSize =
          (row._id &&
            previous?.sizes.find((s) => String(s._id) === row._id)) ||
          previous?.sizes.find(
            (s) => s.size.toLowerCase() === row.size.toLowerCase(),
          ) ||
          // Switching a product to "no size": keep the old variant id when
          // the colour had exactly one row, so carts stay valid.
          (scheme === 'none' && previous?.sizes.length === 1
            ? previous.sizes[0]
            : undefined);
        return {
          _id: previousSize?._id ?? new Types.ObjectId(),
          size: row.size,
          stock: row.stock,
        };
      });

      const discountType = variant.discountType ?? DiscountType.NONE;
      const discountValue =
        discountType === DiscountType.NONE ? 0 : Number(variant.discountValue ?? 0);
      let discountEndsAt: Date | null = null;
      if (discountType !== DiscountType.NONE && variant.discountEndsAt) {
        discountEndsAt = new Date(variant.discountEndsAt);
        if (Number.isNaN(discountEndsAt.getTime())) {
          throw new BadRequestException(
            `Invalid “Offer until” date for ${label}`,
          );
        }
        if (discountEndsAt.getTime() <= Date.now()) {
          throw new BadRequestException(
            `“Offer until” for ${label} must be in the future`,
          );
        }
      }
      const price = Math.round(Number(variant.price));
      const sellingPrice = computeSellingPrice(
        price,
        discountType,
        discountValue,
        discountEndsAt,
      );

      const uploaded = newFiles.length ? await this.uploadImages(newFiles) : [];

      result.push({
        _id: previous?._id ?? new Types.ObjectId(),
        color,
        hex: color ? (variant.hex ?? null) : null,
        images: [...kept, ...uploaded],
        price,
        discountType,
        discountValue,
        discountEndsAt,
        sellingPrice,
        costPrice: Math.round(Number(variant.costPrice)),
        sizes,
      });
    }
    return result;
  }

  toPartnerView(product: ProductDocument | Record<string, unknown>) {
    const doc = (
      typeof (product as ProductDocument).toObject === 'function'
        ? (product as ProductDocument).toObject()
        : product
    ) as Record<string, unknown>;
    const variants = ((doc.colorVariants as NormalizedVariant[]) ?? []).map(
      (v) => ({
        id: String(v._id),
        color: v.color ?? null,
        hex: v.hex ?? null,
        images: v.images ?? [],
        price: v.price,
        discountType: v.discountType,
        discountValue: v.discountValue ?? 0,
        discountEndsAt: (() => {
          if (!v.discountEndsAt) return null;
          const ends = new Date(v.discountEndsAt);
          return Number.isNaN(ends.getTime()) ? null : ends.toISOString();
        })(),
        sellingPrice: v.sellingPrice,
        costPrice: v.costPrice,
        sizes: (v.sizes ?? []).map((s) => ({
          id: String(s._id),
          size: s.size,
          stock: s.stock,
        })),
        totalStock: (v.sizes ?? []).reduce((sum, s) => sum + s.stock, 0),
      }),
    );
    const summary = deriveProductSummary(variants);
    const scheme = effectiveScheme(
      doc as { optionScheme?: string | null; colorVariants?: { sizes?: { size: string }[] }[] },
    );
    const customLabel = (doc.optionLabel as string | null | undefined) ?? null;

    return {
      id: String(doc._id),
      businessId: String(doc.businessId),
      partnerId: String(doc.partnerId),
      name: doc.name as string,
      description: doc.description as string,
      category: (doc.category as string | null | undefined) ?? null,
      optionScheme: scheme,
      optionLabel: optionLabelFor(scheme, customLabel),
      customOptionLabel: scheme === 'custom' ? customLabel : null,
      colorVariants: variants,
      coverImage: variants[0]?.images[0] ?? null,
      minPrice: summary.minPrice,
      maxPrice: summary.maxPrice,
      totalStock: summary.totalStock,
      stockStatus:
        (doc.stockStatus as StockStatus | undefined) ??
        stockStatusFromTotal(summary.totalStock),
      clickCount: Number(doc.clickCount ?? 0),
      createdAt: doc.createdAt as Date | undefined,
      updatedAt: doc.updatedAt as Date | undefined,
      soldUnits: 0,
    };
  }

  async listForBusiness(businessId: string, partnerId: string) {
    await this.businessesService.assertOwnedBy(businessId, partnerId);
    const [products, sold] = await Promise.all([
      this.productModel
        .find({
          businessId: new Types.ObjectId(businessId),
          isDeleted: false,
        })
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
      this.soldUnitsByProduct(businessId),
    ]);

    // Backfill stockStatus for products created before the field existed.
    const missing = products.filter((p) => !p.stockStatus);
    if (missing.length) {
      await Promise.all(
        missing.map((p) => {
          const status = stockStatusFromTotal(Number(p.totalStock ?? 0));
          p.stockStatus = status;
          return this.productModel.updateOne(
            { _id: p._id },
            { $set: { stockStatus: status } },
          );
        }),
      );
    }

    return products.map((product) => ({
      ...this.toPartnerView(product),
      soldUnits: sold.get(String(product._id)) ?? 0,
    }));
  }

  /** Units on non-cancelled orders (pending through delivered). */
  private async soldUnitsByProduct(businessId: string) {
    const rows = await this.orderModel.aggregate<{ _id: Types.ObjectId; qty: number }>([
      {
        $match: {
          businessId: new Types.ObjectId(businessId),
          status: { $ne: BusinessOrderStatus.CANCELLED },
        },
      },
      { $unwind: '$items' },
      { $group: { _id: '$items.productId', qty: { $sum: '$items.qty' } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.qty]));
  }

  private async findOwned(id: string, partnerId: string) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid product id');
    }
    const product = await this.productModel.findOne({
      _id: id,
      isDeleted: false,
    });
    if (!product) throw new NotFoundException('Product not found');
    await this.businessesService.assertOwnedBy(
      String(product.businessId),
      partnerId,
    );
    return product;
  }

  async getOne(id: string, partnerId: string) {
    return this.toPartnerView(await this.findOwned(id, partnerId));
  }

  /**
   * Works out category + option scheme for a save. The scheme must be one the
   * category allows; a product may always keep the scheme it already has
   * (older products in e.g. jewellery shops still use S/M/L).
   */
  private async resolveOptions(
    business: { categoryId?: Types.ObjectId | string | null },
    input: { category?: string; optionScheme?: OptionSchemeId; optionLabel?: string },
    current: {
      category: string | null;
      scheme: OptionSchemeId | null;
      customLabel: string | null;
    } | null,
    incomingValues: string[] | null,
  ): Promise<OptionContext> {
    let category = current?.category ?? null;
    if (input.category !== undefined && input.category.trim() !== '') {
      const slug = input.category.trim().toLowerCase();
      if (!(await this.businessesService.isCategorySlug(slug))) {
        throw new BadRequestException(`Unknown category "${input.category}"`);
      }
      category = slug;
    }
    if (!category) category = await this.businessesService.categorySlugOf(business);

    const scheme: OptionSchemeId =
      input.optionScheme ??
      current?.scheme ??
      (incomingValues ? inferOptionScheme(incomingValues) : 'letter');
    if (!isSchemeAllowed(scheme, category) && scheme !== current?.scheme) {
      throw new BadRequestException(
        `${OPTION_SCHEMES[scheme].name} can't be used for ${category ?? 'this'} products`,
      );
    }
    const customLabel =
      scheme === 'custom'
        ? (input.optionLabel ?? current?.customLabel ?? '').trim() || null
        : null;
    return { category, scheme, customLabel };
  }

  async create(
    partnerId: string,
    dto: CreateProductDto,
    files: Express.Multer.File[] = [],
  ) {
    const business = await this.businessesService.assertOwnedBy(
      dto.businessId,
      partnerId,
    );
    if (!isValidObjectId(partnerId)) {
      throw new BadRequestException('Invalid partner id');
    }

    const options = await this.resolveOptions(
      business,
      dto,
      null,
      (dto.colorVariants ?? []).flatMap((v) =>
        (v.sizes ?? []).map((s) => String(s.size)),
      ),
    );
    const colorVariants = await this.normalizeVariants(
      dto.colorVariants,
      files,
      [],
      options.scheme,
    );
    const product = await this.productModel.create({
      businessId: new Types.ObjectId(dto.businessId),
      partnerId: new Types.ObjectId(partnerId),
      name: dto.name.trim(),
      description: dto.description.trim(),
      category: options.category,
      optionScheme: options.scheme,
      optionLabel: options.customLabel,
      colorVariants,
      ...deriveProductSummary(colorVariants),
      isDeleted: false,
    });

    return this.toPartnerView(product);
  }

  async update(
    id: string,
    partnerId: string,
    dto: UpdateProductDto,
    files: Express.Multer.File[] = [],
  ) {
    const product = await this.findOwned(id, partnerId);

    if (dto.name !== undefined) product.name = dto.name.trim();
    if (dto.description !== undefined) {
      product.description = dto.description.trim();
    }

    const plain = product.toObject() as unknown as {
      category?: string | null;
      optionScheme?: string | null;
      optionLabel?: string | null;
      colorVariants: ExistingVariant[];
    };
    const currentScheme = effectiveScheme(plain);
    const optionsTouched =
      dto.category !== undefined ||
      dto.optionScheme !== undefined ||
      dto.optionLabel !== undefined;
    if (optionsTouched || dto.colorVariants !== undefined) {
      const business = await this.businessesService.assertOwnedBy(
        String(product.businessId),
        partnerId,
      );
      const options = await this.resolveOptions(
        business,
        dto,
        {
          category: plain.category ?? null,
          scheme: currentScheme,
          customLabel: plain.optionLabel ?? null,
        },
        null,
      );
      if (options.scheme !== currentScheme && dto.colorVariants === undefined) {
        throw new BadRequestException(
          'Send the colours and sizes again when changing the size type',
        );
      }
      product.set('category', options.category);
      product.set('optionScheme', options.scheme);
      product.set('optionLabel', options.customLabel);
    }

    if (dto.colorVariants !== undefined) {
      const colorVariants = await this.normalizeVariants(
        dto.colorVariants,
        files,
        plain.colorVariants,
        product.optionScheme ?? currentScheme,
      );
      product.set('colorVariants', colorVariants);
      product.set(deriveProductSummary(colorVariants));
    } else if (files.length) {
      throw new BadRequestException('Send colorVariants with new images');
    }

    await product.save();
    return this.toPartnerView(product);
  }

  async softDelete(id: string, partnerId: string) {
    const product = await this.findOwned(id, partnerId);
    product.isDeleted = true;
    await product.save();
    return { id: String(product._id), deleted: true };
  }
}
