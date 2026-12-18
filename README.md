# Asterion Nexus (`CP70055E` Coursework 2)

Full-stack TypeScript implementation of the Asterion Nexus platform from Coursework 1 (`CP70055E — Mobile Web Component Development`), built with React + Vite (offline-first PWA), Express, and Neon Serverless PostgreSQL.

**Live demo:** https://asterion-nexus-cw2.vercel.app

## Setup

### 1. Environment variables

Copy `.env.example` to `.env.local` (or run `neon deploy` if linked with the Neon CLI):

```powershell
Copy-Item .env.example .env.local
```

Set `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) for your Neon PostgreSQL branch. Tables, PL/pgSQL triggers (`BR-01`, `BR-04`, `BR-06`), and the 5-hub seed dataset are created automatically on startup.

### 2. Run locally

```powershell
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- API server (Express): `http://localhost:3001/api/health`

On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.

### 3. Build and test

```powershell
npm run build
npm test
npm start
```

`npm test` runs the Vitest suite covering `BR-01` through `BR-06`, PostgreSQL triggers, JWT/RBAC checks, and offline sync. When `DATABASE_URL` is configured, tests run in an isolated temporary schema and drop it on exit; without it, they run against embedded PGlite.

## Demo walkthrough

Use the user selector and **Online / Offline** toggle in the header to test each role:

1. **Inspections (`Field Engineer`)** — Save a project checklist for offline use (encrypted in IndexedDB with `AES-256-GCM`), switch offline, enter readings and attach evidence, sign on the canvas, and queue the report. Switch back online to sync, test duplicate replay, or click **Simulate server update** before syncing to trigger a conflict flag.
2. **Procedures (`Lead Specialist`)** — Inspect core (locked) and variant (regional) steps, branch a new regional version (new UUID + `SHA-256`), test that weakening the Houston `1850 Nm ± 25 Nm` tolerance is rejected, submit and approve a proposal, or withdraw Nordic partner IP steps.
3. **Scheduling (`Project Manager`)** — Review and resolve offline sync conflicts, test the **Expired cert**, **Expired tool**, and **Double-booking** presets, and reserve / confirm / release two-phase resource leases.
4. **Audit Log (`Auditor`)** — Verify the `SHA-256` hash chain, load a point-in-time historical snapshot (with saved signature image), and export a JSON dossier.
5. **Analytics (`Director`)** — Adjust `ε` and run Laplace-noised hub reuse and tool wear queries, observe the cumulative budget guard (`12.0 ε`), and inspect project metadata redaction per clearance tier.

## Project structure

- `src/shared/` — Domain types (`domain.ts`), CBSE component interfaces (`contracts.ts`), and canonical `SHA-256` serialization (`cryptoUtils.ts`).
- `src/server/db/` — Neon PostgreSQL pool/client adapter, schema + PL/pgSQL WORM triggers (`neonPostgres.ts`), env loader (`loadNeonEnv.ts`), and seed data (`seed.ts`).
- `src/server/components/` — The 7 domain components (`IdentityAccessComponent`, `ProcedureRegistryComponent`, `SpecialistAllocationComponent`, `FieldInspectionComponent`, `SyncConflictResolverComponent`, `AuditLedgerComponent`, `GovernanceAnalyticsComponent`).
- `src/server/gateway/apiRouter.ts` — Express REST API with JWT and RBAC middleware.
- `src/client/pages/` — `InspectionsPage`, `ProceduresPage`, `SchedulingPage`, `AuditPage`, `AnalyticsPage`.
- `src/client/components/` — `SignaturePad`, `OutboxPanel`, `Notice`.
- `src/client/lib/` — `api.ts`, `storage.ts` (encrypted IndexedDB), `seal.ts` (offline `SHA-256` sealing).
- `api/index.ts`, `scripts/bundle-api.mjs`, `vercel.json` — Vercel serverless deployment configuration.
- `tests/` — Vitest unit and HTTP integration tests.
- `docs/CW2_ARCHITECTURE_TRACEABILITY.md` — CW1-to-CW2 traceability matrix.
