import { ForbiddenException } from '@nestjs/common';
import { BusinessStatus } from './schemas/business.schema.js';

export const BUSINESS_ACCESS = {
  [BusinessStatus.PENDING]: {
    code: 'BUSINESS_PENDING_APPROVAL',
    message: 'Your business is pending admin approval',
  },
  [BusinessStatus.REJECTED]: {
    code: 'BUSINESS_REJECTED',
    message: 'Your business registration was not approved',
  },
  [BusinessStatus.SUSPENDED]: {
    code: 'BUSINESS_SUSPENDED',
    message: 'Your business has been suspended',
  },
} as const;

export type BusinessAccessCode =
  (typeof BUSINESS_ACCESS)[keyof typeof BUSINESS_ACCESS]['code'];

export type BusinessAccessInfo = {
  id: string;
  name: string;
  status: string;
};

/** Prefer a status the partner can still recover from. */
export function pickUnapprovedStatus(
  businesses: { status: string }[],
): BusinessStatus.PENDING | BusinessStatus.REJECTED | BusinessStatus.SUSPENDED {
  const statuses = businesses.map((b) => b.status);
  if (statuses.includes(BusinessStatus.PENDING)) return BusinessStatus.PENDING;
  if (statuses.includes(BusinessStatus.SUSPENDED)) return BusinessStatus.SUSPENDED;
  if (statuses.includes(BusinessStatus.REJECTED)) return BusinessStatus.REJECTED;
  return BusinessStatus.PENDING;
}

export class BusinessAccessException extends ForbiddenException {
  constructor(options: {
    status: string;
    businesses?: BusinessAccessInfo[];
    message?: string;
    code?: string;
  }) {
    const fallback = BUSINESS_ACCESS[BusinessStatus.PENDING];
    const known =
      BUSINESS_ACCESS[options.status as keyof typeof BUSINESS_ACCESS] ?? fallback;
    super({
      statusCode: 403,
      error: 'Forbidden',
      message: options.message ?? known.message,
      code: options.code ?? known.code,
      businessStatus: options.status,
      ...(options.businesses ? { businesses: options.businesses } : {}),
    });
  }
}
