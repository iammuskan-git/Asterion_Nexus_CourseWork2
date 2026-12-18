import crypto from 'node:crypto';
import { canonicalStringify } from '@shared/cryptoUtils';

const JWT_SECRET =
  process.env.ASTERION_JWT_SECRET ??
  'asterion-nexus-zero-trust-hmac-256-coursework2-secret-key';

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function computeCanonicalHash(payload: unknown): string {
  return sha256Hex(canonicalStringify(payload));
}

export function newUUID(): string {
  return crypto.randomUUID();
}

/** Lightweight RFC 7519-compliant HS256 JWT implementation using node:crypto */
export function signJwt(payload: Record<string, unknown>, expiresInHours = 12): {
  token: string;
  issuedAt: string;
  expiresAt: string;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + expiresInHours * 3600;
  const header = { alg: 'HS256', typ: 'JWT' };
  const fullPayload = { ...payload, iat: nowSec, exp: expSec };

  const encode = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');

  const headerB64 = encode(header);
  const payloadB64 = encode(fullPayload);
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(signingInput)
    .digest('base64url');

  return {
    token: `${signingInput}.${signature}`,
    issuedAt: new Date(nowSec * 1000).toISOString(),
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

export function verifyJwt<T extends Record<string, unknown>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signature] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(signingInput)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as T & { exp?: number };

    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

/** Laplace distribution sampler Lap(0, scale) for Differential Privacy (FR-08 / BR-02) */
export function sampleLaplaceNoise(scale: number): number {
  if (scale <= 0) return 0;
  // u in (-0.5, 0.5) avoiding exact -0.5 or 0.5
  const raw = crypto.randomInt(1, 1_000_000) / 1_000_000 - 0.5;
  const sign = raw < 0 ? -1 : 1;
  return -scale * sign * Math.log(1 - 2 * Math.abs(raw));
}
