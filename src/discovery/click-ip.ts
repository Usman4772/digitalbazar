import { createHash } from 'node:crypto';
import type { Request } from 'express';

/** Resolve client IP (works with trust proxy + x-forwarded-for). */
export function clientIp(req: Request): string | null {
  const raw =
    (typeof req.ip === 'string' && req.ip) ||
    (Array.isArray(req.ips) && req.ips[0]) ||
    req.socket?.remoteAddress ||
    null;
  if (!raw) return null;
  // Normalize IPv6-mapped IPv4 (:ffff:127.0.0.1 → 127.0.0.1)
  const ip = raw.replace(/^::ffff:/i, '').trim();
  return ip || null;
}

export function hashIp(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}
