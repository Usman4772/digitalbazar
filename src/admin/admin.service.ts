import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { digitsOnly } from '../common/phone.js';
import { AdminLoginDto } from './dto/admin-login.dto.js';

@Injectable()
export class AdminService {
  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
  ) {}

  login(dto: AdminLoginDto) {
    const expectedPhone = digitsOnly(
      this.config.getOrThrow<string>('ADMIN_PHONE'),
    );
    const expectedPassword = this.config.getOrThrow<string>('ADMIN_PASSWORD');
    const phone = digitsOnly(dto.phone);

    if (!expectedPhone || !expectedPassword) {
      throw new UnauthorizedException('Admin credentials are not configured');
    }

    if (phone !== expectedPhone || dto.password !== expectedPassword) {
      throw new UnauthorizedException('Invalid admin phone or password');
    }

    const accessToken = this.jwt.sign({
      role: 'admin',
      phone: expectedPhone,
    });

    return {
      accessToken,
      role: 'admin' as const,
    };
  }
}
