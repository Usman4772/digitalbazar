import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { BusinessesService } from '../businesses/businesses.service.js';
import {
  ApprovedBusiness,
  SkipApprovedBusiness,
} from './approved-business.decorator.js';
import { ApprovedBusinessGuard } from './approved-business.guard.js';
import { AuthService } from './auth.service.js';
import { PartnerLoginDto } from './dto/partner-login.dto.js';
import { UpdateBusinessSettingsDto } from './dto/update-business-settings.dto.js';
import { CurrentPartner } from './partner.decorator.js';
import { PartnerGuard, type PartnerJwtPayload } from './partner.guard.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly businessesService: BusinessesService,
  ) {}

  @Post('login')
  login(@Body() dto: PartnerLoginDto) {
    return this.authService.login(dto);
  }

  /**
   * Current partner + live business statuses from the database.
   * Allowed for pending/rejected/suspended accounts so the dashboard can
   * refresh after an admin decision (and so they can see a status screen).
   */
  @Get('me')
  @UseGuards(PartnerGuard, ApprovedBusinessGuard)
  @SkipApprovedBusiness()
  me(@CurrentPartner() partner: PartnerJwtPayload) {
    return this.authService.me(partner.sub);
  }

  @Get('me/businesses')
  @UseGuards(PartnerGuard, ApprovedBusinessGuard)
  @SkipApprovedBusiness()
  myBusinesses(@CurrentPartner() partner: PartnerJwtPayload) {
    return this.businessesService.listForPartner(partner.sub);
  }

  @Patch('me/businesses/:id/settings')
  @UseGuards(PartnerGuard, ApprovedBusinessGuard)
  @ApprovedBusiness({ source: 'param', key: 'id', required: true })
  updateSettings(
    @Param('id') id: string,
    @Body() dto: UpdateBusinessSettingsDto,
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.businessesService.updateSettings(id, partner.sub, dto);
  }

  /** Upload or replace the shop-page cover banner (multipart field "cover"). */
  @Post('me/businesses/:id/cover')
  @UseGuards(PartnerGuard, ApprovedBusinessGuard)
  @ApprovedBusiness({ source: 'param', key: 'id', required: true })
  @UseInterceptors(
    FileInterceptor('cover', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  updateCover(
    @Param('id') id: string,
    @UploadedFile() cover: Express.Multer.File | undefined,
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.businessesService.updateCover(id, partner.sub, cover);
  }

  @Delete('me/businesses/:id/cover')
  @UseGuards(PartnerGuard, ApprovedBusinessGuard)
  @ApprovedBusiness({ source: 'param', key: 'id', required: true })
  removeCover(
    @Param('id') id: string,
    @CurrentPartner() partner: PartnerJwtPayload,
  ) {
    return this.businessesService.removeCover(id, partner.sub);
  }
}
