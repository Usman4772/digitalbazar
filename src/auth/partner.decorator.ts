import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { PartnerJwtPayload } from './partner.guard.js';

export const CurrentPartner = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PartnerJwtPayload => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ partner: PartnerJwtPayload }>();
    return request.partner;
  },
);
