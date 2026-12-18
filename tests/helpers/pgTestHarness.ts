import { PGlite } from '@electric-sql/pglite';
import { ensureEnvFilesLoaded } from '@server/db/loadNeonEnv';
import {
  createNeonPostgresAdapter,
  type PgDatabaseAdapter,
  type PgQueryable,
  type PgQueryResult,
} from '@server/db/neonPostgres';
import crypto from 'node:crypto';

ensureEnvFilesLoaded();

/**
 * Creates an isolated PostgreSQL test adapter:
 * - When TEST_DATABASE_URL, DATABASE_URL_UNPOOLED, or DATABASE_URL is present in `.env.local` / `.env`,
 *   runs directly against live Neon Serverless PostgreSQL inside an ephemeral schema (using the direct
 *   unpooled connection so session-level `SET search_path` works reliably without PgBouncer interference,
 *   and drops the ephemeral schema on `close()`).
 * - Otherwise falls back to an isolated in-memory PostgreSQL engine (PGlite).
 */
export async function createIsolatedPostgresTestAdapter(): Promise<PgDatabaseAdapter> {
  const neonDirectUrl =
    process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.DATABASE_URL;

  if (neonDirectUrl && neonDirectUrl.startsWith('postgres')) {
    const schemaName = `cw2_test_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const baseNeon = createNeonPostgresAdapter(neonDirectUrl);
    await baseNeon.execMultiStatement(`CREATE SCHEMA "${schemaName}";`);

    return {
      metadata: baseNeon.metadata,
      async query<TRow = Record<string, unknown>>(
        sql: string,
        params: unknown[] = []
      ): Promise<PgQueryResult<TRow>> {
        return baseNeon.withTransaction(async (tx) => {
          await tx.query(`SET LOCAL search_path TO "${schemaName}", public`);
          return tx.query<TRow>(sql, params);
        });
      },

      async withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T> {
        return baseNeon.withTransaction(async (tx) => {
          await tx.query(`SET LOCAL search_path TO "${schemaName}", public`);
          return fn(tx);
        });
      },

      async execMultiStatement(sql: string): Promise<void> {
        await baseNeon.execMultiStatement(
          `SET search_path TO "${schemaName}", public;\n${sql}`
        );
      },

      async close(): Promise<void> {
        await baseNeon.execMultiStatement(
          `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE;`
        );
        await baseNeon.close();
      },
    };
  }

  const pg = new PGlite();

  return {
    async query<TRow = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<PgQueryResult<TRow>> {
      const res = await pg.query<TRow>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },

    async withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => {
        const wrapped: PgQueryable = {
          async query<TRow = Record<string, unknown>>(
            sql: string,
            params: unknown[] = []
          ): Promise<PgQueryResult<TRow>> {
            const res = await tx.query<TRow>(sql, params);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        };
        return fn(wrapped);
      });
    },

    async execMultiStatement(sql: string): Promise<void> {
      await pg.exec(sql);
    },

    async close(): Promise<void> {
      await pg.close();
    },
  };
}
