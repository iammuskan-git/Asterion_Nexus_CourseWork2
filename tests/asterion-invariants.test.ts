import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  buildAsterionContainer,
  type AsterionComponentContainer,
} from '@server/container';
import { createNeonPostgresAdapter } from '@server/db/neonPostgres';
import { createIsolatedPostgresTestAdapter } from './helpers/pgTestHarness';

describe('Asterion Nexus CW2 — Neon PostgreSQL CBSE Contracts & PL/pgSQL WORM Invariants (BR-01 to BR-06)', () => {
  let c: AsterionComponentContainer;

  beforeEach(async () => {
    const dbAdapter = await createIsolatedPostgresTestAdapter();
    c = await buildAsterionContainer({ dbAdapter, seed: true });
  });

  afterEach(async () => {
    await c.db.close();
  });

  it('requires DATABASE_URL when instantiating Neon Serverless PostgreSQL Pool directly', () => {
    expect(() => createNeonPostgresAdapter('')).toThrow(
      /NEON_DATABASE_URL_MISSING/
    );
  });

  it('BR-01 (Procedure Immutability & CoreStep Lock): mints new UUID/SHA-256 on branch, blocks weakening CoreStep torque tolerances, and enforces PL/pgSQL WORM trigger', async () => {
    const base = await c.procedureRegistry.getPublishedProcedure(
      'proc-14mw-v2-houston'
    );
    expect(base).not.toBeNull();

    // 1. Valid regional variant preserves CoreSteps and mints new UUID + SHA-256
    const branched = await c.procedureRegistry.branchRegionalVariant({
      baseProcedureId: base!.procedureId,
      newVersionTag: 'v2.5.0-STAVANGER-ICE',
      regionalHubId: 'STAVANGER',
      approvedByLeadId: 'usr-ls-houston',
      addedVariantSteps: [
        {
          stepNumber: 5,
          kind: 'VARIANT',
          title: 'Arctic Rotor Hub De-Icing Verification',
          instruction: 'Confirm blade root heating loop continuity.',
          safetyCritical: false,
          expectedUnit: 'Ohms',
          siteCondition: 'Sub-Zero Arctic Sea Spray',
          regionalHubId: 'STAVANGER',
          approvedByLead: 'usr-ls-houston',
          operatingConditionTags: ['ARCTIC'],
          owningOrganisation: 'Asterion Stavanger Hub',
          ipLicenseClause: 'INTERNAL-SHAREABLE',
          targetValue: 12,
          mandatoryTolerance: 1.5,
        },
      ],
    });

    expect(branched.procedureId).not.toBe(base!.procedureId);
    expect(branched.sha256Checksum).not.toBe(base!.sha256Checksum);
    expect(branched.parentProcedureId).toBe(base!.procedureId);

    // 2. Attempting to loosen Houston 14 MW CoreStep torque tolerance (±25 Nm -> ±90 Nm) must fail
    await expect(
      c.procedureRegistry.submitProposal({
        title: 'Invalid Loosened Torque Proposal',
        globalVersion: 'v2.6.0-INVALID',
        equipmentSpec: base!.equipmentSpec,
        authorId: 'usr-ls-houston',
        authorHub: 'HOUSTON',
        parentProcedureId: base!.procedureId,
        steps: [
          {
            stepNumber: 1,
            kind: 'CORE',
            title: 'Weakened Flange Torque',
            instruction: 'Unsafe loosening attempt',
            safetyCritical: true,
            expectedUnit: 'Nm',
            invariantRuleId: 'INV-HOU-14MW-TORQUE-01',
            immutableLock: true,
            targetValue: 1850,
            mandatoryTolerance: 90,
          },
        ],
      })
    ).rejects.toThrow(/CoreStep Lock Violation/);

    // 3. Direct PostgreSQL UPDATE on a PUBLISHED procedure's checksum/steps is aborted by PL/pgSQL trigger
    await expect(
      c.db.query(
        `UPDATE procedures SET sha256_checksum = 'tampered' WHERE procedure_id = $1`,
        [base!.procedureId]
      )
    ).rejects.toThrow(/BR-01_PROCEDURE_IMMUTABILITY_VIOLATION/);
  });

  it('BR-02 (IP Quarantine & Differential Privacy): redacts proprietary TIER_3 client metadata for non-cleared users and blocks comparative reconstruction attacks', async () => {
    const rawNorthSea = await c.fieldInspection.getProjectById(
      'proj-northsea-14mw'
    );
    expect(rawNorthSea?.clientName).toContain('Caledonia Offshore');

    // Director in Perth has TIER_1_STANDARD clearance -> TIER_3 North Sea metadata must be redacted
    const redactedForDirector = await c.fieldInspection.getProjectById(
      'proj-northsea-14mw',
      'usr-dir-perth'
    );
    expect(redactedForDirector?.redacted).toBe(true);
    expect(redactedForDirector?.clientName).toContain('REDACTED');
    expect(redactedForDirector?.confidentialNotes).toContain('BR-02');

    // Cleared Aberdeen Field Engineer gets unredacted operational view
    const clearedForEngineer = await c.fieldInspection.getProjectById(
      'proj-northsea-14mw',
      'usr-fe-aberdeen'
    );
    expect(clearedForEngineer?.redacted).toBe(false);
    expect(clearedForEngineer?.clientName).toBe(
      'Caledonia Offshore Wind Ventures Ltd'
    );

    // Differential privacy budget exhaustion blocks comparative reconstruction attacks
    for (let i = 0; i < 4; i++) {
      const okDash =
        await c.governanceAnalytics.generateDifferentialPrivacyDashboard(
          'usr-dir-perth',
          3.0
        );
      expect(okDash.queryAllowed).toBe(true);
      expect(okDash.hubMetrics).toHaveLength(5);
    }
    const blockedDash =
      await c.governanceAnalytics.generateDifferentialPrivacyDashboard(
        'usr-dir-perth',
        1.0
      );
    expect(blockedDash.queryAllowed).toBe(false);
    expect(blockedDash.antiInferenceWarning).toContain(
      'Comparative Reconstruction Attack Prevention'
    );
  });

  it('BR-03 (Certification, Calibration & PostgreSQL FOR UPDATE Two-Phase Lock): blocks expired certs, expired ISO-17025 tools, and overlapping double-bookings', async () => {
    // 1. Expired engineer certification blocked
    await expect(
      c.specialistAllocation.reserveResource({
        projectId: 'proj-northsea-14mw',
        engineerId: 'usr-fe-expired',
        toolId: 'tool-ut-02',
        assignmentStart: '2026-12-25T06:00:00.000Z',
        assignmentEnd: '2026-12-28T18:00:00.000Z',
        requestedBy: 'usr-pm-aberdeen',
      })
    ).rejects.toThrow(/BR-03 Certification Lock/);

    // 2. Expired ISO 17025 tool calibration blocked
    await expect(
      c.specialistAllocation.reserveResource({
        projectId: 'proj-northsea-14mw',
        engineerId: 'usr-fe-houston',
        toolId: 'tool-expired-03',
        assignmentStart: '2026-12-25T06:00:00.000Z',
        assignmentEnd: '2026-12-28T18:00:00.000Z',
        requestedBy: 'usr-pm-aberdeen',
      })
    ).rejects.toThrow(/BR-03 Calibration Lock/);

    // 3. Valid Phase-1 lease -> Phase-2 confirm -> blocks overlapping double-booking
    const lease = await c.specialistAllocation.reserveResource({
      projectId: 'proj-northsea-14mw',
      engineerId: 'usr-fe-houston',
      toolId: 'tool-ut-02',
      assignmentStart: '2026-12-25T06:00:00.000Z',
      assignmentEnd: '2026-12-28T18:00:00.000Z',
      requestedBy: 'usr-pm-aberdeen',
    });
    expect(lease.distributedLock).toBe('LEASE_PENDING');

    const confirmed = await c.specialistAllocation.confirmReservation(
      lease.allocationId,
      lease.leaseToken,
      'usr-pm-aberdeen'
    );
    expect(confirmed.distributedLock).toBe('CONFIRMED_LOCKED');

    // Overlapping window for same tool/engineer must fail
    await expect(
      c.specialistAllocation.reserveResource({
        projectId: 'proj-houston-bop',
        engineerId: 'usr-fe-houston',
        toolId: 'tool-ut-02',
        assignmentStart: '2026-12-26T06:00:00.000Z',
        assignmentEnd: '2026-12-30T18:00:00.000Z',
        requestedBy: 'usr-pm-aberdeen',
      })
    ).rejects.toThrow(/Two-Phase Concurrency Lock Conflict/);
  });

  it('BR-04 & BR-05 (Signature Binding, Tamper Detection, Idempotency & Figure 7.0 Dual-Commit Conflict Bifurcation)', async () => {
    const bundle = await c.fieldInspection.packageOfflineInspectionBundle(
      'proj-northsea-14mw',
      'usr-fe-aberdeen'
    );

    const sealedReport = await c.fieldInspection.sealAndVerifyReport({
      projectId: bundle.project.projectId,
      procedureId: bundle.procedure.procedureId,
      engineerId: 'usr-fe-aberdeen',
      idempotencyKey: 'idem-unit-test-001',
      evidenceRecords: bundle.procedure.steps.map((s) => ({
        stepRefNumber: s.stepNumber,
        stepTitle: s.title,
        stepKind: s.kind,
        measuredReading: s.targetValue ?? 100,
        expectedUnit: s.expectedUnit,
        checklistCompleted: true,
        notes: 'Offline measurement nominal',
        capturedAt: '2026-12-18T10:00:00.000Z',
      })),
      clientSignature: {
        signerName: 'Alistair Sterling',
        signerRole: 'Commissioning Witness',
        signerOrg: 'Caledonia Offshore',
        touchCanvasVector: [
          [
            { x: 10, y: 20, t: 5 },
            { x: 80, y: 55, t: 45 },
          ],
        ],
        signatureImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        signedTimestamp: '2026-12-18T10:05:00.000Z',
      },
    });

    expect(c.fieldInspection.verifySignatureIntegrity(sealedReport)).toBe(true);

    // Tampering with a signed sensor reading breaks cryptographic verification & rejects sync
    const tamperedReport = structuredClone(sealedReport);
    tamperedReport.evidenceRecords[0].measuredReading = 999;
    expect(c.fieldInspection.verifySignatureIntegrity(tamperedReport)).toBe(
      false
    );
    await expect(
      c.syncConflictResolver.pushOfflineBatch({
        idempotencyKey: 'idem-tampered-999',
        clientDeviceId: 'test-pwa',
        transmittedAtUTC: new Date().toISOString(),
        sealedReport: tamperedReport,
      })
    ).rejects.toThrow(/BR-04 Tamper Detection Alert/);

    // Simulate concurrent Lead Specialist server revision while Field Engineer was offline
    await c.procedureRegistry.branchRegionalVariant({
      baseProcedureId: bundle.procedure.procedureId,
      newVersionTag: 'v2.5.0-CONCURRENT-SERVER-UPGRADE',
      regionalHubId: 'ABERDEEN',
      approvedByLeadId: 'usr-ls-houston',
      addedVariantSteps: [
        {
          stepNumber: 5,
          kind: 'VARIANT',
          title: 'Concurrent Storm Damper Check',
          instruction: 'Added on server while mobile tablet was air-gapped.',
          safetyCritical: false,
          expectedUnit: 'bar',
          siteCondition: 'Storm Force 10',
          regionalHubId: 'ABERDEEN',
          approvedByLead: 'usr-ls-houston',
          operatingConditionTags: ['STORM'],
          owningOrganisation: 'Asterion Aberdeen Hub',
          ipLicenseClause: 'INTERNAL',
          targetValue: 20,
          mandatoryTolerance: 2,
        },
      ],
    });

    // Reconnect and push valid offline report -> triggers Figure 7.0 Dual-Commit Conflict Bifurcation!
    const ack1 = await c.syncConflictResolver.pushOfflineBatch({
      idempotencyKey: sealedReport.idempotencyKey,
      clientDeviceId: 'test-pwa',
      transmittedAtUTC: new Date().toISOString(),
      sealedReport,
    });

    expect(ack1.conflictDetected).toBe(true);
    expect(ack1.finalSyncState).toBe('COMMITTED_WITH_CONFLICT_FLAG');
    expect(ack1.conflictRecord?.status).toBe('OPEN_PM_REVIEW');

    // BR-05 Idempotent replay returns duplicateIgnored = true and adds zero extra audit blocks
    const ledgerCountBeforeReplay = (await c.auditLedger.listAuditRecords())
      .length;
    const ack2 = await c.syncConflictResolver.pushOfflineBatch({
      idempotencyKey: sealedReport.idempotencyKey,
      clientDeviceId: 'test-pwa',
      transmittedAtUTC: new Date().toISOString(),
      sealedReport,
    });
    expect(ack2.duplicateIgnored).toBe(true);
    expect((await c.auditLedger.listAuditRecords()).length).toBe(
      ledgerCountBeforeReplay
    );

    // Direct PostgreSQL overwrite of signed report findings is aborted by BR-04 PL/pgSQL trigger
    await expect(
      c.db.query(
        `UPDATE inspection_reports SET payload_hash = 'forged' WHERE report_id = $1`,
        [sealedReport.reportId]
      )
    ).rejects.toThrow(/BR-04_SIGNATURE_BINDING_VIOLATION/);
  });

  it('BR-06 (PostgreSQL WORM Audit Ledger & Forensic Dossier): verifies Merkle hash chain and aborts SQL UPDATE/DELETE via PL/pgSQL WORM trigger', async () => {
    const chain = await c.auditLedger.verifyEntireChain();
    expect(chain.valid).toBe(true);
    expect(chain.checkedCount).toBeGreaterThanOrEqual(3);

    // Direct PostgreSQL UPDATE or DELETE on audit_records must be aborted by fn_br06_worm_audit_ledger()
    await expect(
      c.db.query(
        `UPDATE audit_records SET summary = 'erased' WHERE ledger_index = 1`
      )
    ).rejects.toThrow(/BR-06_WORM_VIOLATION/);

    await expect(
      c.db.query(`DELETE FROM audit_records WHERE ledger_index = 1`)
    ).rejects.toThrow(/BR-06_WORM_VIOLATION/);

    // Reconstruct Temporal Snapshot & Court-Defensible Forensic Dossier
    const snapshot = await c.auditLedger.reconstructHistoricalSnapshot(
      'rep-northsea-t06-verified'
    );
    expect(snapshot.signatureTamperEvidentValid).toBe(true);
    expect(snapshot.engineerCertValidAtTime).toBe(true);

    const dossier = await c.auditLedger.generateDossier(
      'proj-northsea-14mw',
      'usr-aud-singapore'
    );
    expect(dossier.chainVerification.valid).toBe(true);
    expect(dossier.snapshots.length).toBeGreaterThanOrEqual(1);
    expect(dossier.dossierDigestSHA256).toHaveLength(64);
  });
});
