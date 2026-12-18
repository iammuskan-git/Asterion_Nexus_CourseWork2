import dotenv from 'dotenv';
import path from 'node:path';
import { parseEnv } from '@neon/env';
import neonPolicy from '../../../neon';

let loaded = false;

/**
 * Loads environment variables from `.env.local` (written by `neon deploy`)
 * and `.env`, then validates them against `neon.ts` via `@neon/env`.
 */
export function ensureEnvFilesLoaded(): void {
  if (loaded) return;
  dotenv.config({
    path: [
      path.resolve(process.cwd(), '.env.local'),
      path.resolve(process.cwd(), '.env'),
    ],
  });
  loaded = true;
}

export interface ResolvedNeonPostgresConfig {
  databaseUrl: string;
  databaseUrlUnpooled: string;
  branchName?: string;
  branchId?: string;
}

export function resolveNeonPostgresEnv(
  overrideConnectionString?: string
): ResolvedNeonPostgresConfig {
  ensureEnvFilesLoaded();

  if (overrideConnectionString !== undefined) {
    const trimmed = overrideConnectionString.trim();
    if (!trimmed) {
      throw new Error(
        'NEON_DATABASE_URL_MISSING: DATABASE_URL is required. Run `neon deploy` to pull Neon variables into `.env.local`.'
      );
    }
    return {
      databaseUrl: trimmed,
      databaseUrlUnpooled: trimmed,
      branchName: process.env.NEON_BRANCH,
      branchId: process.env.NEON_BRANCH_ID,
    };
  }

  // Validate against neon.ts policy using @neon/env when both DATABASE_URL & DATABASE_URL_UNPOOLED exist
  if (process.env.DATABASE_URL && process.env.DATABASE_URL_UNPOOLED) {
    const parsed = parseEnv(neonPolicy);
    return {
      databaseUrl: parsed.postgres.databaseUrl.trim(),
      databaseUrlUnpooled: parsed.postgres.databaseUrlUnpooled.trim(),
      branchName: parsed.branch?.name ?? process.env.NEON_BRANCH,
      branchId: parsed.branch?.id ?? process.env.NEON_BRANCH_ID,
    };
  }

  if (process.env.DATABASE_URL) {
    const parsed = parseEnv(neonPolicy, ['DATABASE_URL']);
    const url = parsed.postgres.databaseUrl.trim();
    return {
      databaseUrl: url,
      databaseUrlUnpooled: url,
      branchName: process.env.NEON_BRANCH,
      branchId: process.env.NEON_BRANCH_ID,
    };
  }

  throw new Error(
    'NEON_DATABASE_URL_MISSING: Environment variable DATABASE_URL is required. Run `neon deploy` to pull Neon variables into `.env.local`.'
  );
}
