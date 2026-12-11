import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { isValidObjectId, Model, Types } from 'mongoose';
import { CategoriesService } from '../categories/categories.service.js';
import {
  COVER_TRANSFORMATION,
  CloudinaryService,
} from '../cloudinary/cloudinary.service.js';
import {
  normalizePakistaniPhone,
  PAKISTANI_PHONE_MESSAGE,
} from '../common/phone.js';
import {
  Partner,
  PartnerDocument,
  PartnerRole,
} from '../partners/schemas/partner.schema.js';
import {
  BusinessAccessException,
  pickUnapprovedStatus,
} from './business-access.js';
import {
  DEFAULT_COMMISSION_PERCENT,
  normalizeCommissionPercent,
} from '../billing/platform-fee.js';
import { RegisterBusinessDto } from './dto/register-business.dto.js';
import {
  Business,
  BusinessDocument,
  BusinessStatus,
} from './schemas/business.schema.js';


const MAX_COVER_BYTES = 5 * 1024 * 1024;
const ALLOWED_COVER_TYPES = new Set(['jpeg', 'png', 'webp']);

/** Detect the image format from the first bytes of the file. */
export function sniffImageType(buffer?: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export type PartnerBusinessView = {
  id: string;
  name: string;
  slug: string;
  city: string;
  logoUrl: string;
  /** Wide banner on the public shop page; unset = branded gradient. */
  coverUrl?: string | null;
  description: string;
  status: BusinessStatus | string;
  address?: string;
  location?: { lat: number; lng: number };
  deliveryFee: number;
  commissionPercent: number | null;
  category: { id: string; name: string; slug: string } | null;
};

export function accountStatusOf(
  businesses: { status: string }[],
): 'approved' | 'pending' | 'rejected' | 'suspended' | 'none' {
  if (!businesses.length) return 'none';
  if (businesses.some((b) => b.status === BusinessStatus.APPROVED)) {
    return 'approved';
  }
  return pickUnapprovedStatus(businesses);
}

@Injectable()
export class BusinessesService {
  constructor(
    @InjectModel(Business.name)
    private readonly businessModel: Model<BusinessDocument>,
    @InjectModel(Partner.name)
    private readonly partnerModel: Model<PartnerDocument>,
    private readonly categoriesService: CategoriesService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  private normalizePhone(phone: string) {
    const normalized = normalizePakistaniPhone(phone);
    if (!normalized) {
      throw new BadRequestException(PAKISTANI_PHONE_MESSAGE);
    }
    return normalized;
  }

  private slugify(value: string) {
    return value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
  }

  private async uniqueSlug(name: string) {
    const base = this.slugify(name) || 'business';
    let slug = base;
    let attempt = 0;

    while (await this.businessModel.exists({ slug })) {
      attempt += 1;
      slug = `${base}-${attempt}`;
    }

    return slug;
  }


  private parseLocation(dto: RegisterBusinessDto) {
    const hasLat = dto.lat != null;
    const hasLng = dto.lng != null;
    if (hasLat !== hasLng) {
      throw new BadRequestException(
        'Both latitude and longitude are required to save a map pin',
      );
    }

    const address = dto.address?.trim() || undefined;
    if (!hasLat || !hasLng) {
      return { address, location: undefined };
    }

    const lat = Number(dto.lat);
    const lng = Number(dto.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new BadRequestException('Latitude must be between -90 and 90');
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new BadRequestException('Longitude must be between -180 and 180');
    }

    return { address, location: { lat, lng } };
  }

  async checkPhone(phoneRaw: string) {
    const phone = this.normalizePhone(phoneRaw);
    const partner = await this.partnerModel.findOne({ phone }).lean().exec();

    if (!partner) {
      return { exists: false as const, phone };
    }

    const businessCount = await this.businessModel.countDocuments({
      partnerId: partner._id,
    });

    return {
      exists: true as const,
      phone,
      partnerName: partner.name,
      businessCount,
    };
  }

  async register(dto: RegisterBusinessDto, logo?: Express.Multer.File) {
    if (!logo) {
      throw new BadRequestException('Business logo is required');
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (!allowed.includes(logo.mimetype)) {
      throw new BadRequestException('Logo must be a JPG, PNG, or WebP image');
    }

    if (logo.size > 5 * 1024 * 1024) {
      throw new BadRequestException('Logo must be 5MB or smaller');
    }

    const phone = this.normalizePhone(dto.phone);
    const category = await this.categoriesService.findById(dto.categoryId);
    if (!category) {
      throw new BadRequestException('Invalid category');
    }

    let partner = await this.partnerModel.findOne({ phone }).exec();

    if (partner) {
      const valid = await bcrypt.compare(dto.password, partner.passwordHash);
      if (!valid) {
        throw new UnauthorizedException('Incorrect password for this phone number');
      }

      if (partner.role !== PartnerRole.PARTNER) {
        partner.role = PartnerRole.PARTNER;
        await partner.save();
      }
    } else {
      if (!dto.partnerName?.trim()) {
        throw new BadRequestException(
          'Your name is required when creating a new account',
        );
      }

      const passwordHash = await bcrypt.hash(dto.password, 10);
      try {
        partner = await this.partnerModel.create({
          name: dto.partnerName.trim(),
          phone,
          passwordHash,
          role: PartnerRole.PARTNER,
        });
      } catch (error: unknown) {
        const code =
          typeof error === 'object' && error && 'code' in error
            ? (error as { code?: number }).code
            : undefined;
        if (code === 11000) {
          throw new ConflictException('An account with this phone already exists');
        }
        throw error;
      }
    }

    const upload = await this.cloudinaryService.uploadImage(logo);
    const slug = await this.uniqueSlug(dto.businessName);

    const { address, location } = this.parseLocation(dto);

    const business = await this.businessModel.create({
      partnerId: partner._id,
      name: dto.businessName.trim(),
      slug,
      categoryId: category._id,
      city: dto.city.trim(),
      logoUrl: upload.secure_url,
      description: (dto.description ?? '').trim(),
      status: BusinessStatus.PENDING,
      whatsappPhone: phone,
      ...(address ? { address } : {}),
      ...(location ? { location } : {}),
    });

    return {
      id: business._id,
      name: business.name,
      slug: business.slug,
      city: business.city,
      logoUrl: business.logoUrl,
      status: business.status,
      address: business.address,
      location: business.location,
      partnerId: partner._id,
      partnerName: partner.name,
      phone: partner.phone,
    };
  }

  async listForPartner(partnerId: string | Types.ObjectId) {
    if (!isValidObjectId(partnerId)) return [];
    const businesses = await this.businessModel
      .find({ partnerId: new Types.ObjectId(String(partnerId)) })
      .sort({ createdAt: -1 })
      .populate('categoryId', 'name slug')
      .lean()
      .exec();

    return businesses.map((business) => {
      const category = business.categoryId as unknown as {
        _id: Types.ObjectId;
        name: string;
        slug: string;
      } | null;

      return {
        id: String(business._id),
        name: business.name,
        slug: business.slug,
        city: business.city,
        logoUrl: business.logoUrl,
        coverUrl: business.coverUrl ?? null,
        description: business.description,
        status: business.status,
        address: business.address,
        location: business.location,
        deliveryFee: business.deliveryFee ?? 0,
        commissionPercent:
          business.commissionPercent == null
            ? null
            : Number(business.commissionPercent),
        category: category
          ? { id: String(category._id), name: category.name, slug: category.slug }
          : null,
      };
    });
  }

  async updateSettings(
    businessId: string,
    partnerId: string,
    settings: { deliveryFee?: number },
  ) {
    const business = await this.assertOwnedBy(businessId, partnerId);
    if (settings.deliveryFee !== undefined) {
      business.deliveryFee = Math.max(0, Math.round(settings.deliveryFee));
    }
    await business.save();
    const [updated] = (await this.listForPartner(partnerId)).filter(
      (item) => item.id === String(business._id),
    );
    return updated;
  }

  /**
   * Upload (or replace) the shop-page cover banner. The file type is checked
   * from its magic bytes, not just the client-sent MIME type.
   */
  async updateCover(
    businessId: string,
    partnerId: string,
    cover?: Express.Multer.File,
  ) {
    const business = await this.assertOwnedBy(businessId, partnerId);
    if (!cover) {
      throw new BadRequestException('Cover image is required');
    }
    if (cover.size > MAX_COVER_BYTES) {
      throw new BadRequestException('Cover image must be 5MB or smaller');
    }
    if (!ALLOWED_COVER_TYPES.has(sniffImageType(cover.buffer) ?? '')) {
      throw new BadRequestException('Cover must be a JPG, PNG, or WebP image');
    }
    const upload = await this.cloudinaryService.uploadImage(
      cover,
      'business-covers',
      COVER_TRANSFORMATION,
    );
    business.coverUrl = upload.secure_url;
    await business.save();
    return this.partnerView(businessId, partnerId);
  }

  /** Remove the cover; the public shop page falls back to the gradient. */
  async removeCover(businessId: string, partnerId: string) {
    const business = await this.assertOwnedBy(businessId, partnerId);
    business.coverUrl = undefined;
    await business.save();
    return this.partnerView(businessId, partnerId);
  }

  private async partnerView(businessId: string, partnerId: string) {
    const [view] = (await this.listForPartner(partnerId)).filter(
      (item) => item.id === businessId,
    );
    return view;
  }

  /** Category slug of a business (null when unset or unknown). */
  async categorySlugOf(business: {
    categoryId?: Types.ObjectId | string | null;
  }): Promise<string | null> {
    const id = business.categoryId ? business.categoryId.toString() : '';
    if (!isValidObjectId(id)) return null;
    const category = await this.categoriesService.findById(id);
    return category?.slug ?? null;
  }

  /** True when `slug` is one of the marketplace categories. */
  async isCategorySlug(slug: string): Promise<boolean> {
    return Boolean(await this.categoriesService.findBySlug(slug));
  }

  async assertOwnedBy(
    businessId: string,
    partnerId: string,
  ): Promise<BusinessDocument> {
    if (!isValidObjectId(businessId)) {
      throw new BadRequestException('Invalid business id');
    }
    const business = await this.businessModel.findById(businessId).exec();
    if (!business) {
      throw new NotFoundException('Business not found');
    }
    if (String(business.partnerId) !== String(partnerId)) {
      throw new UnauthorizedException('You do not own this business');
    }
    return business;
  }

  async listPending() {
    const businesses = await this.businessModel
      .find({ status: BusinessStatus.PENDING })
      .sort({ createdAt: -1 })
      .populate('partnerId', 'name phone')
      .populate('categoryId', 'name slug')
      .lean()
      .exec();

    return businesses.map((business) => {
      const partner = business.partnerId as unknown as {
        _id: Types.ObjectId;
        name: string;
        phone: string;
      } | null;
      const category = business.categoryId as unknown as {
        _id: Types.ObjectId;
        name: string;
        slug: string;
      } | null;

      return {
        id: business._id,
        name: business.name,
        slug: business.slug,
        city: business.city,
        logoUrl: business.logoUrl,
        description: business.description,
        status: business.status,
        address: business.address,
        location: business.location,
        createdAt: (business as { createdAt?: Date }).createdAt,
        category: category
          ? { id: category._id, name: category.name, slug: category.slug }
          : null,
        partner: partner
          ? { id: partner._id, name: partner.name, phone: partner.phone }
          : null,
      };
    });
  }

  async setStatus(
    id: string,
    status: 'approved' | 'rejected',
    options?: { commissionPercent?: number },
  ) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid business id');
    }

    const business = await this.businessModel.findById(id).exec();
    if (!business) {
      throw new NotFoundException('Business not found');
    }

    if (business.status !== BusinessStatus.PENDING) {
      throw new BadRequestException(
        `Business is already ${business.status}`,
      );
    }

    if (status === 'approved') {
      let percent = DEFAULT_COMMISSION_PERCENT;
      try {
        percent =
          options?.commissionPercent == null
            ? DEFAULT_COMMISSION_PERCENT
            : normalizeCommissionPercent(options.commissionPercent);
      } catch {
        throw new BadRequestException(
          'Platform fee percent must be between 0 and 100',
        );
      }
      business.commissionPercent = percent;
      business.commissionSetAt = new Date();
      business.status = BusinessStatus.APPROVED;
    } else {
      business.status = BusinessStatus.REJECTED;
    }
    await business.save();

    return {
      id: business._id,
      name: business.name,
      status: business.status,
      commissionPercent: business.commissionPercent,
    };
  }

  async setCommissionPercent(id: string, commissionPercent: number) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid business id');
    }
    let percent: number;
    try {
      percent = normalizeCommissionPercent(commissionPercent);
    } catch {
      throw new BadRequestException(
        'Platform fee percent must be between 0 and 100',
      );
    }
    const business = await this.businessModel.findById(id).exec();
    if (!business) throw new NotFoundException('Business not found');
    if (
      business.status !== BusinessStatus.APPROVED &&
      business.status !== BusinessStatus.SUSPENDED
    ) {
      throw new BadRequestException(
        'Only approved or suspended shops can have a platform fee percent',
      );
    }
    business.commissionPercent = percent;
    business.commissionSetAt = new Date();
    await business.save();
    return {
      id: business._id,
      name: business.name,
      status: business.status,
      commissionPercent: business.commissionPercent,
    };
  }

  async suspend(id: string) {
    return this.setLifecycleStatus(id, BusinessStatus.SUSPENDED, [
      BusinessStatus.APPROVED,
    ]);
  }

  async reinstate(id: string) {
    return this.setLifecycleStatus(id, BusinessStatus.APPROVED, [
      BusinessStatus.SUSPENDED,
    ]);
  }

  private async setLifecycleStatus(
    id: string,
    next: BusinessStatus,
    from: BusinessStatus[],
  ) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid business id');
    }
    const business = await this.businessModel.findById(id).exec();
    if (!business) throw new NotFoundException('Business not found');
    if (!from.includes(business.status)) {
      throw new BadRequestException(
        `Cannot move shop from ${business.status} to ${next}`,
      );
    }
    business.status = next;
    await business.save();
    return {
      id: business._id,
      name: business.name,
      status: business.status,
      commissionPercent: business.commissionPercent,
    };
  }

  async listAllForAdmin(query?: {
    status?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const filter: Record<string, unknown> = {};
    if (query?.status) {
      if (!Object.values(BusinessStatus).includes(query.status as BusinessStatus)) {
        throw new BadRequestException('Unknown status');
      }
      filter.status = query.status;
    }
    if (query?.q?.trim()) {
      const q = query.q.trim();
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { city: { $regex: q, $options: 'i' } },
        { slug: { $regex: q, $options: 'i' } },
      ];
    }

    const limit = Math.min(Math.max(Number(query?.limit) || 6, 1), 100);
    const page = Math.max(Number(query?.page) || 1, 1);

    const [businesses, total] = await Promise.all([
      this.businessModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('partnerId', 'name phone')
        .populate('categoryId', 'name slug')
        .lean()
        .exec(),
      this.businessModel.countDocuments(filter),
    ]);

    const items = businesses.map((business) => {
      const partner = business.partnerId as unknown as {
        _id: Types.ObjectId;
        name: string;
        phone: string;
      } | null;
      const category = business.categoryId as unknown as {
        _id: Types.ObjectId;
        name: string;
        slug: string;
      } | null;

      return {
        id: String(business._id),
        name: business.name,
        slug: business.slug,
        city: business.city,
        logoUrl: business.logoUrl,
        description: business.description,
        status: business.status,
        address: business.address,
        location: business.location,
        deliveryFee: business.deliveryFee ?? 0,
        commissionPercent:
          business.commissionPercent == null
            ? null
            : Number(business.commissionPercent),
        commissionSetAt: business.commissionSetAt ?? null,
        createdAt: (business as { createdAt?: Date }).createdAt,
        category: category
          ? { id: String(category._id), name: category.name, slug: category.slug }
          : null,
        partner: partner
          ? { id: String(partner._id), name: partner.name, phone: partner.phone }
          : null,
      };
    });

    return {
      items,
      page,
      limit,
      total,
      hasMore: (page - 1) * limit + items.length < total,
    };
  }

  /** The named business must belong to this partner and be approved. */
  async assertApprovedForPartner(businessId: string, partnerId: string) {
    const business = await this.assertOwnedBy(businessId, partnerId);
    if (business.status !== BusinessStatus.APPROVED) {
      throw new BusinessAccessException({ status: business.status });
    }
    return business;
  }

  /** The partner must own at least one approved business. */
  async assertHasApprovedBusiness(partnerId: string) {
    const businesses = await this.listForPartner(partnerId);
    if (!businesses.some((b) => b.status === BusinessStatus.APPROVED)) {
      throw new BusinessAccessException({
        status: pickUnapprovedStatus(businesses),
        businesses: businesses.map((b) => ({
          id: b.id,
          name: b.name,
          status: b.status,
        })),
      });
    }
    return businesses;
  }

  denyIfNoApprovedBusiness(businesses: PartnerBusinessView[]) {
    if (businesses.some((b) => b.status === BusinessStatus.APPROVED)) return;
    if (!businesses.length) return;
    throw new BusinessAccessException({
      status: pickUnapprovedStatus(businesses),
      businesses: businesses.map((b) => ({
        id: b.id,
        name: b.name,
        status: b.status,
      })),
    });
  }
}
