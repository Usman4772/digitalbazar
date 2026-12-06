import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { isValidObjectId, Model } from 'mongoose';
import {
  accountStatusOf,
  BusinessesService,
} from '../businesses/businesses.service.js';
import {
  normalizePakistaniPhone,
  PAKISTANI_PHONE_MESSAGE,
} from '../common/phone.js';
import {
  Partner,
  PartnerDocument,
  PartnerRole,
} from '../partners/schemas/partner.schema.js';
import { PartnerLoginDto } from './dto/partner-login.dto.js';
import type { PartnerJwtPayload } from './partner.guard.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(Partner.name)
    private readonly partnerModel: Model<PartnerDocument>,
    private readonly businessesService: BusinessesService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: PartnerLoginDto) {
    const phone = normalizePakistaniPhone(dto.phone);
    if (!phone) {
      throw new UnauthorizedException(PAKISTANI_PHONE_MESSAGE);
    }

    const partner = await this.partnerModel.findOne({ phone }).exec();
    if (!partner || partner.role !== PartnerRole.PARTNER) {
      throw new UnauthorizedException('Invalid phone or password');
    }

    const valid = await bcrypt.compare(dto.password, partner.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid phone or password');
    }

    const businesses = await this.businessesService.listForPartner(partner._id);
    // A partner with no businesses yet can still sign in to register one.
    // If they have businesses but none are approved, login is rejected.
    this.businessesService.denyIfNoApprovedBusiness(businesses);

    const payload: PartnerJwtPayload = {
      sub: String(partner._id),
      role: 'partner',
      phone: partner.phone,
      name: partner.name,
    };

    return {
      accessToken: this.jwt.sign(payload),
      ...this.toMe(partner, businesses),
    };
  }

  /** Fresh account + business statuses from the database. */
  async me(partnerId: string) {
    if (!isValidObjectId(partnerId)) {
      throw new NotFoundException('Partner not found');
    }
    const partner = await this.partnerModel.findById(partnerId).exec();
    if (!partner || partner.role !== PartnerRole.PARTNER) {
      throw new NotFoundException('Partner not found');
    }
    const businesses = await this.businessesService.listForPartner(partner._id);
    return this.toMe(partner, businesses);
  }

  private toMe(partner: PartnerDocument, businesses: Awaited<ReturnType<BusinessesService['listForPartner']>>) {
    const createdAt = (partner as unknown as { createdAt?: Date }).createdAt;
    return {
      partner: {
        id: String(partner._id),
        name: partner.name,
        phone: partner.phone,
        role: partner.role,
        ...(createdAt ? { createdAt } : {}),
      },
      accountStatus: accountStatusOf(businesses),
      businesses,
    };
  }
}
