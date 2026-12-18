# Coursework 2 Technical Architecture & CW1-to-Code Traceability Matrix

**Module:** `CP70055E — Mobile Web Component Development` (University of West London)  
**System:** Asterion Nexus — Component-Based Offline-First Mobile Web Platform

---

## 1. Realization of CW1 Component Model (Figures 4.0, 5.0, 6.0 & Table 8)

Each conceptual and refactored component from **Coursework 1** is realized as an encapsulated TypeScript class explicitly implementing its formal contract interface from [`src/shared/contracts.ts`](../src/shared/contracts.ts) and wired through constructor dependency injection in [`src/server/container.ts`](../src/server/container.ts):

| CW1 Interface & Component (Table 8 / Fig 5.0 / Fig 6.0) | CW2 Implementation File | Key Operations Implemented |
| :--- | :--- | :--- |
| **`IIdentityAndAccess`** (`Identity & Trust Manager`) | [`IdentityAccessComponent.ts`](../src/server/components/IdentityAccessComponent.ts) | `authenticate()`, `verifySessionToken()`, `checkCurrentAuthority()`, `enforceInformationBarrier()`, `redactConfidentialMetadata()`, `logPrivilegedAction()` |
| **`IProcedureCatalog`** / **`IProcedureRegistry`** (`Knowledge & Procedure Registry`) | [`ProcedureRegistryComponent.ts`](../src/server/components/ProcedureRegistryComponent.ts) | `getPublishedProcedure()`, `submitProposal()`, `validateRules()`, `branchRegionalVariant()`, `submitPeerReview()`, `publishApprovedProcedure()`, `flagPartnerWithdrawal()` |
| **`IResourceManager`** / **`ISpecialistAllocation`** (`Specialist Allocation Engine`) | [`SpecialistAllocationComponent.ts`](../src/server/components/SpecialistAllocationComponent.ts) | `verifyCertification()`, `reserveResource()`, `confirmReservation()`, `releaseLock()`, `listEngineers()`, `listTools()` |
| **`IEvidenceCapture`** / **`IFieldInspectionService`** (`Field Inspection Service`) | [`FieldInspectionComponent.ts`](../src/server/components/FieldInspectionComponent.ts) & [`LocalCryptoHasher.ts`](../src/client/edge-agent/LocalCryptoHasher.ts) | `packageOfflineInspectionBundle()`, `sealAndVerifyReport()`, `verifySignatureIntegrity()`, `sealInspectionOffline()` |
| **`IOfflineSyncBroker`** / **`ISyncConflictResolver`** (`Sync & Conflict Resolution Engine`) | [`SyncConflictResolverComponent.ts`](../src/server/components/SyncConflictResolverComponent.ts) | `pushOfflineBatch()`, `verifyIdempotencyToken()`, `detectConcurrentProcedureRevision()`, `resolveConflictDiscrepancy()`, `getDelta()` |
| **`IAuditLedger`** / **`IAuditProvenanceService`** (`Audit & Evidence Ledger`) | [`AuditLedgerComponent.ts`](../src/server/components/AuditLedgerComponent.ts) | `appendLogEntry()`, `verifyProof()`, `verifyEntireChain()`, `reconstructHistoricalSnapshot()`, `generateDossier()` |
| **`IGovernanceAnalytics`** (`Governance & Privacy Analytics`) | [`GovernanceAnalyticsComponent.ts`](../src/server/components/GovernanceAnalyticsComponent.ts) | `generateDifferentialPrivacyDashboard()`, Laplace noise engine $\text{Lap}(\Delta f/\epsilon)$, anti-inference query budget tracker |
| **`Local Edge Sync Agent`** (Figure 6.0 Mobile Web Client Tier) | [`EncryptedIndexedDBStore.ts`](../src/client/edge-agent/EncryptedIndexedDBStore.ts), [`LocalCryptoHasher.ts`](../src/client/edge-agent/LocalCryptoHasher.ts), [`sw.js`](../public/sw.js) | Web Crypto `AES-256-GCM` encrypted IndexedDB vault, offline submission outbox queue, Web Crypto `SHA-256` sealer, Service Worker offline caching |

---

## 2. Formal Business Rules & System Invariants Traceability (CW1 Table 7 & Table 8 Part A)

| Rule ID | CW1 Invariant Specification | Application-Layer Enforcement | Persistence-Layer / Cryptographic Enforcement | Automated Test Coverage |
| :--- | :--- | :--- | :--- | :--- |
| **BR-01** | **Procedure Immutability & Safety Locks:** Published specs are read-only; updates mint a new `UUID` + `SHA-256`; `CoreStep` tolerances cannot be weakened. | `ProcedureRegistryComponent.validateRules()` rejects removing parent `CoreStep`s or loosening `mandatoryTolerance` (e.g., Houston 14 MW `1850 Nm ± 25 Nm`). | PostgreSQL PL/pgSQL trigger `trg_procedures_br01_immutability` (`fn_br01_procedure_immutability()`) aborts `UPDATE` on `PUBLISHED` checksums/`JSONB` steps. | `tests/asterion-invariants.test.ts` (`BR-01`) |
| **BR-02** | **IP Quarantine & Differential Privacy:** Client proprietary data isolated; cross-hub analytics use Laplace differential privacy. | `IdentityAccessComponent.redactConfidentialMetadata()` masks `TIER_3_PROPRIETARY_QUARANTINE` projects; `GovernanceAnalyticsComponent` injects $\text{Lap}(\Delta f/\epsilon)$ noise & caps cumulative $\epsilon \le 12.0$. | Zero raw client names or notes enter analytics queries; per-user $\epsilon$ ledger stored in PostgreSQL `privacy_query_budget`. | `tests/asterion-invariants.test.ts` (`BR-02`) |
| **BR-03** | **Certification & Calibration Lock:** Blocks engineers/tools whose certifications or ISO 17025 calibrations expire during project; prevents double-booking. | `SpecialistAllocationComponent.verifyCertification()` validates cert expiry, NIST/ISO-17025 calibration due dates, tool wear cycles, and schedule overlap. | PostgreSQL ACID transaction with row-level `SELECT ... FOR UPDATE` pessimistic locking (`LEASE_PENDING` → `CONFIRMED_LOCKED`) and cryptographic `leaseToken`. | `tests/asterion-invariants.test.ts` (`BR-03`) |
| **BR-04** | **Signature Binding:** Touch-canvas signatures are cryptographically bound to findings; signed payloads cannot be overwritten. | `TouchSignatureCanvas` captures `{x, y, t}` stroke vectors; `LocalCryptoHasher` & `FieldInspectionComponent` verify deterministic `SHA-256` digests. | PostgreSQL PL/pgSQL trigger `trg_inspections_br04_signature_binding` (`fn_br04_signature_binding()`) aborts `UPDATE` on `is_locked_signed_copy = TRUE` payloads. | `tests/asterion-invariants.test.ts` (`BR-04`) & `tests/api-gateway.test.ts` |
| **BR-05** | **Offline Idempotency & Dual-Commit Bifurcation:** Reconnection deduplicates retries and bifurcates concurrent procedure revisions (Figure 7.0). | `SyncConflictResolverComponent.pushOfflineBatch()` checks `sync_idempotency_log` (`JSONB`) and executes Dual-Commit (`COMMITTED_WITH_CONFLICT_FLAG` + `ConflictDiscrepancyRecord`). | PostgreSQL `UNIQUE` constraint on `idempotency_key` + ACID transaction committing both signed evidence and PM discrepancy record. | `tests/asterion-invariants.test.ts` (`BR-05`) & `tests/api-gateway.test.ts` |
| **BR-06** | **Audit Append-Only (WORM):** Compliance ledger entries must never be altered or deleted. | `AuditLedgerComponent.appendLogEntry()` serializes chain links via `LOCK TABLE audit_records IN EXCLUSIVE MODE` and computes `merkleProof = SHA-256(...)`. | PostgreSQL PL/pgSQL trigger `trg_audit_br06_worm` (`BEFORE UPDATE OR DELETE`) physically raises `BR-06_WORM_VIOLATION`. | `tests/asterion-invariants.test.ts` (`BR-06`) |

---

## 3. Functional (`FR-01`–`FR-08`) & Non-Functional (`NFR-01`–`NFR-06`) Matrix

- **FR-01 (Identity & Access):** HS256 Zero-Trust JWT issuance & verification (`src/server/utils/crypto.ts`), RBAC middleware (`requireAuth`, `requireRoles` in `apiRouter.ts`), and 6 operational personas (`US-01`–`US-06`).
- **FR-02 (Procedure Authoring):** [`ProcedureAuthoringStudio.tsx`](../src/client/components/ProcedureAuthoringStudio.tsx) + `ProcedureRegistryComponent.ts`.
- **FR-03 (Resource Scheduling):** [`SpecialistBookingCalendar.tsx`](../src/client/components/SpecialistBookingCalendar.tsx) + `SpecialistAllocationComponent.ts`.
- **FR-04 (Offline Execution):** [`FieldInspectionWorkspace.tsx`](../src/client/components/FieldInspectionWorkspace.tsx) + `EncryptedIndexedDBStore.ts` + `public/sw.js`.
- **FR-05 (Data Synchronization):** Outbox reconciliation console + idempotency replay verifier + Figure 7.0 Dual-Commit conflict bifurcation.
- **FR-06 (Client Sign-Off):** [`TouchSignatureCanvas.tsx`](../src/client/components/TouchSignatureCanvas.tsx) pointer/touch stroke vector capture + `SHA-256` payload binding.
- **FR-07 (Immutable Audit):** [`AuditLedgerExplorer.tsx`](../src/client/components/AuditLedgerExplorer.tsx) Merkle chain verifier, `HistoricalSnapshot` reconstructor, and `ForensicDossier` exporter.
- **FR-08 (Enterprise Analytics):** [`GovernancePrivacyDashboard.tsx`](../src/client/components/GovernancePrivacyDashboard.tsx) Laplace differential privacy dashboard across Aberdeen, Houston, Singapore, Stavanger, and Perth.
- **NFR-01 to NFR-06:** `<100ms` local IndexedDB state updates, `/api/health` availability monitor, Web Crypto `AES-256-GCM` encryption at rest + `SHA-256` hashing, reload-persistent encrypted drafts/outbox, indexed sub-second PostgreSQL `JSONB`/`GIN` WORM queries, and `>= 48px` (`min-h-12`) touch targets with WCAG 2.1 AA Daylight High-Contrast mode.
