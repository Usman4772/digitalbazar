import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BillingService } from '../billing/billing.service.js';
import { monthPeriodKey } from '../billing/platform-fee.js';
import { BusinessesService } from '../businesses/businesses.service.js';
import { AdminGuard } from './admin.guard.js';
import { AdminService } from './admin.service.js';
import { AdminLoginDto } from './dto/admin-login.dto.js';
import { ApproveBusinessDto } from './dto/approve-business.dto.js';
import { SetCommissionDto } from './dto/set-commission.dto.js';

@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly businessesService: BusinessesService,
    private readonly billingService: BillingService,
  ) {}

  @Post('login')
  login(@Body() dto: AdminLoginDto) {
    return this.adminService.login(dto);
  }

  @Get('overview')
  @UseGuards(AdminGuard)
  overview(@Query('days') days?: string) {
    return this.billingService.overview(days ? Number(days) : 30);
  }

  @Get('businesses/pending')
  @UseGuards(AdminGuard)
  listPending() {
    return this.businessesService.listPending();
  }

  @Get('businesses')
  @UseGuards(AdminGuard)
  async listBusinesses(
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('days') days?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.businessesService.listAllForAdmin({
      status,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    const span = Math.min(Math.max(Number(days) || 30, 7), 365);
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (span - 1));

    const [fees, unpaid] = await Promise.all([
      this.billingService.platformFeesByBusiness(since),
      this.billingService.unpaidTotalsByBusiness(result.items.map((s) => s.id)),
    ]);

    return {
      ...result,
      items: result.items.map((shop) => {
        const unpaidRow = unpaid.get(shop.id);
        return {
          ...shop,
          platformFeeInRange: fees.get(shop.id) ?? 0,
          unpaidInvoiceTotal: unpaidRow?.unpaidTotal ?? 0,
          unpaidInvoiceCount: unpaidRow?.unpaidCount ?? 0,
          rangeDays: span,
        };
      }),
    };
  }

  @Patch('businesses/:id/approve')
  @UseGuards(AdminGuard)
  approve(@Param('id') id: string, @Body() dto: ApproveBusinessDto) {
    return this.businessesService.setStatus(id, 'approved', {
      commissionPercent: dto.commissionPercent,
    });
  }

  @Patch('businesses/:id/reject')
  @UseGuards(AdminGuard)
  reject(@Param('id') id: string) {
    return this.businessesService.setStatus(id, 'rejected');
  }

  @Patch('businesses/:id/commission')
  @UseGuards(AdminGuard)
  setCommission(@Param('id') id: string, @Body() dto: SetCommissionDto) {
    return this.businessesService.setCommissionPercent(
      id,
      dto.commissionPercent,
    );
  }

  @Patch('businesses/:id/suspend')
  @UseGuards(AdminGuard)
  suspend(@Param('id') id: string) {
    return this.businessesService.suspend(id);
  }

  @Patch('businesses/:id/reinstate')
  @UseGuards(AdminGuard)
  reinstate(@Param('id') id: string) {
    return this.businessesService.reinstate(id);
  }

  @Get('invoices')
  @UseGuards(AdminGuard)
  listInvoices(
    @Query('status') status?: string,
    @Query('periodKey') periodKey?: string,
    @Query('businessId') businessId?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.billingService.listInvoices({
      status,
      periodKey,
      businessId,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('invoices/generate')
  @UseGuards(AdminGuard)
  generateInvoices(@Body() body?: { periodKey?: string }) {
    const periodKey =
      body?.periodKey?.trim() ||
      (() => {
        const current = monthPeriodKey(new Date());
        const [y, m] = current.split('-').map(Number);
        const d = new Date(Date.UTC(y, m - 2, 1));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      })();
    return this.billingService.generateForPeriod(periodKey);
  }

  @Patch('invoices/:id/paid')
  @UseGuards(AdminGuard)
  markPaid(@Param('id') id: string) {
    return this.billingService.markPaid(id);
  }

  @Patch('invoices/:id/unpaid')
  @UseGuards(AdminGuard)
  markUnpaid(@Param('id') id: string) {
    return this.billingService.markUnpaid(id);
  }
}
