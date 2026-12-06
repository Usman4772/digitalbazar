import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Admin token required');
    }

    const token = header.slice('Bearer '.length).trim();
    try {
      const payload = this.jwt.verify<{ role?: string }>(token, {
        secret: this.config.get<string>(
          'ADMIN_JWT_SECRET',
          'sabaikjaga-admin-dev-secret',
        ),
      });
      if (payload.role !== 'admin') {
        throw new UnauthorizedException('Admin access only');
      }
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired admin token');
    }
  }
}
