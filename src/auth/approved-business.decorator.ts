import { SetMetadata } from '@nestjs/common';

export const SKIP_APPROVED_BUSINESS_KEY = 'skipApprovedBusiness';
export const APPROVED_BUSINESS_KEY = 'approvedBusiness';

/**
 * How the guard should resolve which business to check.
 * `auto` (the default) looks at params/query/body, then at the product or
 * order named by `:id`, then requires the partner to have at least one
 * approved business.
 */
export type ApprovedBusinessMeta = {
  source: 'auto' | 'param' | 'query' | 'body' | 'product' | 'order' | 'any';
  key?: string;
  /** When set, a missing business id is a 400 rather than the "any approved" fallback. */
  required?: boolean;
};

/** Skip the approval check (still requires a valid partner token). */
export const SkipApprovedBusiness = () =>
  SetMetadata(SKIP_APPROVED_BUSINESS_KEY, true);

/** Override how the guard finds the business for this handler. */
export const ApprovedBusiness = (meta: ApprovedBusinessMeta) =>
  SetMetadata(APPROVED_BUSINESS_KEY, meta);
