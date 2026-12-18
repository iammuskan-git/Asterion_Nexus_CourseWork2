# Asterion Nexus — Coursework 2 Implementation (`CP70055E`)

**University of West London — School of Computing and Engineering**  
**Module:** Mobile Web Component Development (`CP70055E`)  
**Case Study:** *Asterion Nexus — When Shared Knowledge Becomes Operational Evidence*

This repository contains the complete full-stack **Component-Based Software Engineering (CBSE)** implementation of the **Asterion Nexus** platform designed in **Coursework 1: Component Model**. It combines an **Offline-First Progressive Web App (React + TypeScript + Web Crypto `AES-256-GCM` IndexedDB + Service Worker)** with a **Zero-Trust Node.js/Express + Neon Serverless PostgreSQL WORM Backend** enforcing every CW1 system invariant (`BR-01` to `BR-06`).

---

## 1. Quick Start (Neon Serverless PostgreSQL)

### Prerequisites
- **Node.js v22+**
- A **Neon Serverless PostgreSQL** database (`https://console.neon.tech`)

### Configure `.env`
Copy `.env.example` to `.env` and paste your Neon PostgreSQL connection string:
```powershell
Copy-Item .env.example .env
```
Edit `.env`:
```env
DATABASE_URL="postgresql://neondb_owner:YOUR_PASSWORD@ep-your-endpoint.region.aws.neon.tech/neondb?sslmode=require"
PORT=3001
```
*(Uses `@neondatabase/serverless` over Port 443 Secure WebSockets so it works seamlessly even behind campus firewalls that block port `5432`. On first boot, the server automatically creates all PostgreSQL `JSONB` tables, `GIN` indexes, PL/pgSQL WORM triggers, and seeds the 5-Hub North Sea dataset.)*

### Install & Run (Development Mode)
```powershell
npm.cmd install
npm.cmd run dev
```
- **Mobile Web PWA Client:** `http://localhost:5173`
- **Zero-Trust CBSE API Gateway:** `http://localhost:3001/api/health`

> *Note on Windows PowerShell:* If PowerShell script execution policy blocks `npm.ps1`, run `npm.cmd` (e.g., `npm.cmd run dev`, `npm.cmd test`, `npm.cmd run build`).

### Run Automated Invariant & Contract Tests
```powershell
npm.cmd test
```

### Build & Run Unified Production PWA (with Active Service Worker)
```powershell
npm.cmd run build
npm.cmd start
```
In production mode (`npm.cmd start`), Express serves both the compiled PWA (`dist/client`, `manifest.webmanifest`, `sw.js`) and `/api/*` from `http://localhost:3001`.

---

## 2. Step-by-Step Viva / Evaluator Demonstration Guide

The top header includes a **1-Click CW1 Persona Switcher**, an **Offshore Air-Gap Simulator** (`Satellite Online` ↔ `Offshore Air-Gap`), and an **Outdoor Daylight WCAG 2.1 AA High-Contrast Toggle** (`NFR-06`, with `>= 48px` touch targets).

### Demo 1: Offline North Sea 14 MW Turbine Checklist, Touch Sign-Off & Dual-Commit Conflict Bifurcation (`US-01`, `US-05`, `FR-04`–`FR-06`, `BR-04`, `BR-05`)
1. Default persona is **Callum MacLeod (`FIELD_ENGINEER`, Aberdeen Hub)**.
2. In **Offline Checklist & Sign-Off**, select `[ABERDEEN] NS-14MW-ALPHA` and click **Cache Bundle to IndexedDB**.
3. Click **Inspect AES-256-GCM IndexedDB** to verify real `AES-256-GCM` IVs and ciphertexts stored locally (`NFR-03`).
4. Click **Satellite Online (Simulate Offline)** in the top bar to activate **Offshore Air-Gap Mode**.
5. Enter sensor readings against the locked **Houston 14 MW High-Pressure M64 Flange Torque (`1850 Nm ± 25 Nm`)** `CoreStep` invariant, click **Capture NDT Telemetry** to attach ultrasonic evidence, and sign on the **Touch Signature Canvas** (or click **Apply Calibrated Demo Stroke Vector**).
6. *(Optional Conflict Demo)* Click **Simulate Server Concurrent Revision** to publish a server-side update while your tablet holds the older cached specification.
7. Click **Cryptographically Seal & Queue in Offline Outbox (SHA-256)**.
8. Click **Offshore Air-Gap (Restore Satellite)** in the top bar, then click **Reconcile Outbox with Cloud WORM Ledger**:
   - Observe **Figure 7.0 Dual-Commit Conflict Bifurcation** (`COMMITTED_WITH_CONFLICT_FLAG`) preserving the signed field copy in the WORM ledger while routing a conflict discrepancy to the Project Manager.
   - Click **Replay Last Token (Test BR-05 Idempotency)** to verify duplicate satellite transmissions are safely ignored.

### Demo 2: Versioned Procedure Authoring, CoreStep Locks & Partner IP Legal Hold (`US-03`, `FR-02`, `BR-01`)
1. Switch persona in the top bar to **Dr. Elena Vance (`LEAD_SPECIALIST`, Houston Hub)** → automatically opens **Procedure Catalog & Invariants**.
2. Click **Test BR-01 Guard: Attempt Weakening Houston 1850 Nm Torque Lock** to verify the system rejects loosening parent `CoreStep` safety tolerances.
3. Mint a **Regional Hub Variant** (e.g., for `STAVANGER`) and verify a new immutable `UUID` and `SHA-256` checksum are generated without mutating the parent specification.
4. Click **Execute Partner IP Legal Hold (Nordic Consortium)** to quarantine partner-encumbered procedures and mint an IP-clean replacement while keeping historical snapshots intact.

### Demo 3: Two-Phase Distributed Resource Locks & Expiry Enforcement (`US-02`, `FR-03`, `BR-03`)
1. Switch persona to **Fiona Campbell (`PROJECT_MANAGER`, Aberdeen Hub)** → opens **2-Phase Resource Locks & Conflicts**.
2. Click the three `BR-03` test preset buttons (**Expired Engineer Cert**, **Expired ISO-17025 Tool**, **Double-Booking Lock Conflict**) and observe the live Pre-Flight Gate blocking unsafe allocations.
3. Select a valid engineer & calibrated tool, click **Phase 1: Acquire Distributed Resource Lease Lock** (`LEASE_PENDING`), then click **Phase 2: Confirm Distributed Lock** (`CONFIRMED_LOCKED`).
4. Review and resolve any bifurcated offline conflicts in the **Dual-Commit Offline Sync Conflict Inbox**.

### Demo 4: WORM Merkle Chain Audit, Temporal Snapshots & Forensic Dossier (`US-04`, `FR-07`, `BR-06`)
1. Switch persona to **Priya Nair (`AUDITOR`, Singapore Hub)** → opens **WORM Merkle Audit & Dossiers**.
2. Click **Re-Verify Entire WORM Merkle Chain** to validate every `previousHash -> merkleProof` link from Genesis Block `#1` to Head.
3. Run **Point-in-Time Temporal Audit Reconstruction** (`HistoricalSnapshot`) on any sealed report and click **Generate Dossier** → **Download Signed JSON Forensic Dossier**.

### Demo 5: Laplace Differential Privacy & Client IP Quarantine (`US-06`, `FR-08`, `BR-02`)
1. Switch persona to **Marcus Sterling-Hayes (`DIRECTOR`, Perth Hub)** → opens **Differential Privacy & Hubs**.
2. Adjust the **Privacy Parameter $\epsilon$ (Epsilon)** slider and click **Execute Noisy DP Query** to observe Laplace noise $\text{Lap}(\Delta f / \epsilon)$ across all 5 global hubs (Aberdeen, Houston, Singapore, Stavanger, Perth) and the **Comparative Reconstruction Attack Guard** when cumulative $\epsilon$ exceeds `12.0`.
3. Inspect the **BR-02 Client IP Quarantine** panel showing proprietary `TIER_3_PROPRIETARY_QUARANTINE` client names & notes automatically redacted for unauthorized profiles.

---

## 3. Repository Structure

- [`src/shared/domain.ts`](src/shared/domain.ts) — Domain & Type Model entities, value objects, and enums (CW1 Figures 2.0 & 4.0, Table 1).
- [`src/shared/contracts.ts`](src/shared/contracts.ts) — Formal CBSE provided/required interfaces (CW1 Table 8 Part B & Figure 5.0).
- [`src/server/db/neonPostgres.ts`](src/server/db/neonPostgres.ts) — Neon Serverless PostgreSQL connection pool (WSS over port 443), `JSONB` + `GIN` schema, and PL/pgSQL WORM/immutability triggers (`BR-01`, `BR-04`, `BR-06`).
- [`src/server/db/seed.ts`](src/server/db/seed.ts) — 5-Hub North Sea 14 MW Turbine dataset across all 6 personas.
- [`src/server/components/`](src/server/components/) — All 7 decoupled CBSE backend components (`IdentityAccessComponent`, `ProcedureRegistryComponent`, `SpecialistAllocationComponent`, `FieldInspectionComponent`, `SyncConflictResolverComponent`, `AuditLedgerComponent`, `GovernanceAnalyticsComponent`).
- [`src/server/events/EventBus.ts`](src/server/events/EventBus.ts) — Decoupled domain Event Bus (CW1 Section 8.2).
- [`src/server/gateway/apiRouter.ts`](src/server/gateway/apiRouter.ts) — Zero-Trust JWT & RBAC API Gateway (CW1 Section 8.2).
- [`src/client/edge-agent/`](src/client/edge-agent/) — Local Edge Sync Agent (`EncryptedIndexedDBStore` with `AES-256-GCM`, `LocalCryptoHasher` with Web Crypto `SHA-256`, `apiClient`).
- [`src/client/components/`](src/client/components/) — Mobile Web Client UI components (`TouchSignatureCanvas`, `FieldInspectionWorkspace`, `ProcedureAuthoringStudio`, `SpecialistBookingCalendar`, `AuditLedgerExplorer`, `GovernancePrivacyDashboard`).
- [`tests/`](tests/) — Automated Vitest invariant, WORM trigger, and HTTP API Gateway test suite.
- [`docs/CW2_ARCHITECTURE_TRACEABILITY.md`](docs/CW2_ARCHITECTURE_TRACEABILITY.md) — Detailed CW1-to-CW2 traceability matrix for academic assessment.
