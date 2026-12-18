import { Client, Pool, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';
import { resolveNeonPostgresEnv } from './loadNeonEnv';

// Enable Secure WebSocket (WSS over port 443) transport for Neon Serverless PostgreSQL in Node.js
neonConfig.webSocketConstructor = ws;

export interface PgQueryResult<TRow = Record<string, unknown>> {
  rows: TRow[];
  rowCount: number;
}

export interface PgQueryable {
  query<TRow = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<PgQueryResult<TRow>>;
}

export interface PgDatabaseAdapter extends PgQueryable {
  withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T>;
  execMultiStatement(sql: string): Promise<void>;
  close(): Promise<void>;
  metadata?: {
    branchName?: string;
    branchId?: string;
    pooled: boolean;
  };
}

/**
 * Creates a Neon Serverless PostgreSQL adapter wired to `@neon/env` (`neon.ts` + `.env.local`):
 * - Uses pooled `DATABASE_URL` via `Pool` for low-latency queries & single-roundtrip ACID transactions.
 * - Uses direct `DATABASE_URL_UNPOOLED` via `Client` for multi-statement DDL & PL/pgSQL trigger migrations
 *   so PgBouncer transaction-mode pooling never interferes with session/DDL operations.
 */
export function createNeonPostgresAdapter(
  overrideConnectionString?: string
): PgDatabaseAdapter {
  const resolved = resolveNeonPostgresEnv(overrideConnectionString);

  const pool = new Pool({
    connectionString: resolved.databaseUrl,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 15_000,
  });

  // Prevent Node process crash when Neon Serverless scales-to-zero and closes idle WebSockets
  pool.on('error', (err: Error) => {
    console.warn(
      '[Neon PostgreSQL Pool] Idle client connection closed (auto-recovering on next query):',
      err.message
    );
  });

  return {
    metadata: {
      branchName: resolved.branchName,
      branchId: resolved.branchId,
      pooled: resolved.databaseUrl !== resolved.databaseUrlUnpooled,
    },

    async query<TRow = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<PgQueryResult<TRow>> {
      const res = await pool.query(sql, params);
      return {
        rows: res.rows as TRow[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    },

    async withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txQueryable: PgQueryable = {
          async query<TRow = Record<string, unknown>>(
            sql: string,
            params: unknown[] = []
          ): Promise<PgQueryResult<TRow>> {
            const res = await client.query(sql, params);
            return {
              rows: res.rows as TRow[],
              rowCount: res.rowCount ?? res.rows.length,
            };
          },
        };
        const result = await fn(txQueryable);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async execMultiStatement(sql: string): Promise<void> {
      const directClient = new Client({
        connectionString: resolved.databaseUrlUnpooled,
        connectionTimeoutMillis: 15_000,
      });
      await directClient.connect();
      try {
        await directClient.query(sql);
      } finally {
        await directClient.end();
      }
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/**
 * Initializes the Neon PostgreSQL relational + JSONB schema, GIN/B-Tree indexes,
 * and PL/pgSQL WORM & immutability triggers enforcing BR-01, BR-04, and BR-06.
 */
export async function initializeNeonPostgresSchema(
  db: PgDatabaseAdapter
): Promise<void> {
  // Fast-path for serverless cold starts (e.g. Vercel): skip DDL if schema & WORM trigger already exist in current_schema()
  const checkRes = await db.query<{
    audit_tbl: string | null;
    worm_trg: boolean;
  }>(
    `SELECT to_regclass(current_schema() || '.audit_records')::text AS audit_tbl,
            EXISTS (
              SELECT 1 FROM pg_trigger
              WHERE tgname = 'trg_audit_br06_worm'
                AND tgrelid = to_regclass(current_schema() || '.audit_records')
            ) AS worm_trg`
  );
  if (checkRes.rows[0]?.audit_tbl && checkRes.rows[0]?.worm_trg) {
    return;
  }

  await db.execMultiStatement(`
    SELECT pg_advisory_lock(70055001);
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      legacy_ref_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      home_hub TEXT NOT NULL,
      competency_tier TEXT NOT NULL,
      cert_name TEXT NOT NULL,
      cert_valid_from TEXT NOT NULL,
      cert_expiry_date TEXT NOT NULL,
      verified_by_hr BOOLEAN NOT NULL DEFAULT TRUE,
      clearance_tier TEXT NOT NULL,
      permitted_projects_json JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    CREATE TABLE IF NOT EXISTS projects (
      project_id TEXT PRIMARY KEY,
      project_code TEXT NOT NULL UNIQUE,
      client_name TEXT NOT NULL,
      confidential_notes TEXT NOT NULL,
      site_name TEXT NOT NULL,
      operating_hub TEXT NOT NULL,
      regulatory_body TEXT NOT NULL,
      clearance_tier TEXT NOT NULL,
      assigned_procedure_id TEXT NOT NULL,
      turbine_or_asset_spec TEXT NOT NULL,
      metadata_locked BOOLEAN NOT NULL DEFAULT TRUE
    );

    CREATE TABLE IF NOT EXISTS procedures (
      procedure_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      global_version TEXT NOT NULL,
      status TEXT NOT NULL,
      sha256_checksum TEXT NOT NULL,
      equipment_spec TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_hub TEXT NOT NULL,
      parent_procedure_id TEXT,
      effective_timestamp TEXT NOT NULL,
      steps_json JSONB NOT NULL,
      reviews_json JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    CREATE INDEX IF NOT EXISTS idx_procedures_steps_gin
      ON procedures USING GIN (steps_json);

    -- BR-01: PL/pgSQL Trigger preventing in-place mutation of PUBLISHED procedures
    CREATE OR REPLACE FUNCTION fn_br01_procedure_immutability()
    RETURNS TRIGGER AS $$
    BEGIN
      IF OLD.status = 'PUBLISHED' AND NEW.status = 'PUBLISHED'
         AND (OLD.sha256_checksum IS DISTINCT FROM NEW.sha256_checksum
              OR OLD.steps_json IS DISTINCT FROM NEW.steps_json) THEN
        RAISE EXCEPTION 'BR-01_PROCEDURE_IMMUTABILITY_VIOLATION: Published procedures are immutable; publish a new UUID and SHA-256 version instead.';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_procedures_br01_immutability ON procedures;
    CREATE TRIGGER trg_procedures_br01_immutability
      BEFORE UPDATE ON procedures
      FOR EACH ROW
      EXECUTE FUNCTION fn_br01_procedure_immutability();

    CREATE TABLE IF NOT EXISTS tools (
      tool_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      serial_number TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      home_hub TEXT NOT NULL,
      calibration_due_date TEXT NOT NULL,
      torque_accuracy TEXT NOT NULL,
      nist_cert_status BOOLEAN NOT NULL DEFAULT TRUE,
      wear_cycles INTEGER NOT NULL DEFAULT 0,
      max_safe_wear_cycles INTEGER NOT NULL DEFAULT 500
    );

    CREATE TABLE IF NOT EXISTS resource_allocations (
      allocation_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id),
      engineer_id TEXT NOT NULL REFERENCES users(user_id),
      tool_id TEXT NOT NULL REFERENCES tools(tool_id),
      assignment_start TEXT NOT NULL,
      assignment_end TEXT NOT NULL,
      distributed_lock TEXT NOT NULL,
      lease_token TEXT NOT NULL,
      lease_expires_at TEXT NOT NULL,
      client_approved BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_allocations_lock_window
      ON resource_allocations (distributed_lock, assignment_start, assignment_end);

    CREATE TABLE IF NOT EXISTS inspection_reports (
      report_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id),
      procedure_id TEXT NOT NULL REFERENCES procedures(procedure_id),
      procedure_version TEXT NOT NULL,
      procedure_hash_used TEXT NOT NULL,
      engineer_id TEXT NOT NULL REFERENCES users(user_id),
      operating_hub TEXT NOT NULL,
      execution_date TEXT NOT NULL,
      sync_state TEXT NOT NULL,
      is_locked_signed_copy BOOLEAN NOT NULL DEFAULT TRUE,
      evidence_records_json JSONB NOT NULL,
      client_signature_json JSONB,
      payload_hash TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      conflict_flag BOOLEAN NOT NULL DEFAULT FALSE,
      conflict_summary TEXT,
      bifurcated_draft_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_inspections_project_date
      ON inspection_reports (project_id, execution_date DESC);

    -- BR-04: PL/pgSQL Trigger freezing cryptographically signed inspection findings & signature
    CREATE OR REPLACE FUNCTION fn_br04_signature_binding()
    RETURNS TRIGGER AS $$
    BEGIN
      IF OLD.is_locked_signed_copy = TRUE
         AND (OLD.payload_hash IS DISTINCT FROM NEW.payload_hash
              OR OLD.evidence_records_json IS DISTINCT FROM NEW.evidence_records_json
              OR OLD.client_signature_json IS DISTINCT FROM NEW.client_signature_json) THEN
        RAISE EXCEPTION 'BR-04_SIGNATURE_BINDING_VIOLATION: Signed inspection payloads are cryptographically sealed and cannot be overwritten.';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_inspections_br04_signature_binding ON inspection_reports;
    CREATE TRIGGER trg_inspections_br04_signature_binding
      BEFORE UPDATE ON inspection_reports
      FOR EACH ROW
      EXECUTE FUNCTION fn_br04_signature_binding();

    CREATE TABLE IF NOT EXISTS sync_idempotency_log (
      idempotency_key TEXT PRIMARY KEY,
      report_id TEXT NOT NULL,
      ack_json JSONB NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conflict_discrepancies (
      conflict_id TEXT PRIMARY KEY,
      signed_report_id TEXT NOT NULL REFERENCES inspection_reports(report_id),
      project_id TEXT NOT NULL REFERENCES projects(project_id),
      offline_procedure_id TEXT NOT NULL,
      offline_procedure_hash TEXT NOT NULL,
      latest_server_procedure_id TEXT NOT NULL,
      latest_server_procedure_hash TEXT NOT NULL,
      diff_summary TEXT NOT NULL,
      working_draft_notes TEXT NOT NULL,
      status TEXT NOT NULL,
      detected_at TEXT NOT NULL,
      resolved_by TEXT,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_records (
      ledger_index INTEGER PRIMARY KEY,
      timestamp_utc TEXT NOT NULL,
      transaction_uuid TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      hub TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      previous_hash TEXT NOT NULL,
      merkle_proof TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_entity
      ON audit_records (entity_id, ledger_index DESC);

    -- BR-06: PL/pgSQL WORM Append-Only Trigger (Aborts all UPDATE and DELETE operations)
    CREATE OR REPLACE FUNCTION fn_br06_worm_audit_ledger()
    RETURNS TRIGGER AS $$
    BEGIN
      RAISE EXCEPTION 'BR-06_WORM_VIOLATION: Audit ledger entries are append-only in PostgreSQL WORM storage and cannot be altered or deleted.';
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_audit_br06_worm ON audit_records;
    CREATE TRIGGER trg_audit_br06_worm
      BEFORE UPDATE OR DELETE ON audit_records
      FOR EACH ROW
      EXECUTE FUNCTION fn_br06_worm_audit_ledger();

    CREATE TABLE IF NOT EXISTS privacy_query_budget (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      epsilon_spent DOUBLE PRECISION NOT NULL,
      queried_at TEXT NOT NULL
    );

    SELECT pg_advisory_unlock(70055001);
  `);
}
