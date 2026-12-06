import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

export type PartnerJwtPayload = {
  sub: string;
  role: 'partner';
  phone: string;
  name: string;
};

/** Tokens issued before the partner rename carried this role. */
const LEGACY_PARTNER_ROLE = 'business_owner';

export function partnerJwtSecret(config: ConfigService) {
  return (
    config.get<string>('PARTNER_JWT_SECRET') ??
    config.get<string>('OWNER_JWT_SECRET') ??
    'sabaikjaga-owner-dev-secret'
  );
}

@Injectable()
export class PartnerGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<
      Request & { partner?: PartnerJwtPayload }
    >();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Partner token required');
    }

    const token = header.slice('Bearer '.length).trim();
    let payload: { sub?: string; role?: string; phone?: string; name?: string };
    try {
      payload = this.jwt.verify(token, { secret: partnerJwtSecret(this.config) });
    } catch {
      throw new UnauthorizedException('Invalid or expired partner token');
    }
    if (
      !payload.sub ||
      (payload.role !== 'partner' && payload.role !== LEGACY_PARTNER_ROLE)
    ) {
      throw new UnauthorizedException('Partner access only');
    }
    request.partner = {
      sub: payload.sub,
      role: 'partner',
      phone: payload.phone ?? '',
      name: payload.name ?? '',
    };
    return true;
  }
}
