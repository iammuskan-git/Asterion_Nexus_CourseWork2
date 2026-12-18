import type {
  IOfflineSyncBroker,
  OfflineSyncBatchPayload,
  SyncAcknowledgement,
} from '@shared/contracts';
import type {
  ClientProject,
  ConflictDiscrepancyRecord,
  EngineeringProcedure,
  SyncStateEnum,
} from '@shared/domain';
import { newUUID, sha256Hex } from '../utils/crypto';
import { parseJsonb } from '../events/EventBus';
import type { PgDatabaseAdapter } from '../db/neonPostgres';
import type { AuditLedgerComponent } from './AuditLedgerComponent';
import type { FieldInspectionComponent } from './FieldInspectionComponent';
import type { ProcedureRegistryComponent } from './ProcedureRegistryComponent';

/**
 * «business component» SyncConflictResolverComponent (Neon PostgreSQL ACID Edition)
 * Implements IOfflineSyncBroker (CW1 Table 8 Part B.3, Figure 5.0, Figure 7.0 & BR-05)
 */
export class SyncConflictResolverComponent implements IOfflineSyncBroker {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly procedureRegistry: ProcedureRegistryComponent,
    private readonly fieldInspection: FieldInspectionComponent,
    private readonly auditLedger: AuditLedgerComponent
  ) {}

  async verifyIdempotencyToken(
    idempotencyKey: string
  ): Promise<SyncAcknowledgement | null> {
    const res = await this.db.query<{ ack_json: unknown }>(
      'SELECT ack_json FROM sync_idempotency_log WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    const row = res.rows[0];
    if (!row) return null;

    const cached = parseJsonb<SyncAcknowledgement>(row.ack_json);
    return {
      ...cached,
      duplicateIgnored: true,
    };
  }

  async detectConcurrentProcedureRevision(
    procedureId: string,
    usedSha256: string,
    projectId?: string
  ): Promise<{
    diverged: boolean;
    latestProcedure: EngineeringProcedure | null;
    reason?: string;
  }> {
    const usedProc = await this.procedureRegistry.getProcedureById(procedureId);

    if (projectId) {
      const proj = await this.fieldInspection.getProjectById(projectId);
      if (proj && proj.assignedProcedureId !== procedureId) {
        const latestAssigned = await this.procedureRegistry.getProcedureById(
          proj.assignedProcedureId
        );
        return {
          diverged: true,
          latestProcedure: latestAssigned,
          reason: `Project ${proj.projectCode} upgraded active specification from ${procedureId} (${usedProc?.globalVersion ?? 'legacy'}) to ${proj.assignedProcedureId} (${latestAssigned?.globalVersion ?? 'latest'}) while mobile unit was offline.`,
        };
      }
    }

    if (!usedProc) {
      return {
        diverged: true,
        latestProcedure: null,
        reason: `Offline procedure ${procedureId} does not exist in central catalog.`,
      };
    }

    if (usedProc.status === 'WITHDRAWN_LEGAL_HOLD') {
      return {
        diverged: true,
        latestProcedure: usedProc,
        reason: `Procedure ${usedProc.globalVersion} was placed under WITHDRAWN_LEGAL_HOLD while inspection was offline.`,
      };
    }

    if (usedProc.sha256Checksum !== usedSha256) {
      return {
        diverged: true,
        latestProcedure: usedProc,
        reason: `Procedure SHA-256 mismatch: offline used ${usedSha256.slice(0, 12)}... vs server ${usedProc.sha256Checksum.slice(0, 12)}...`,
      };
    }

    return {
      diverged: false,
      latestProcedure: usedProc,
    };
  }

  async pushOfflineBatch(
    batch: OfflineSyncBatchPayload
  ): Promise<SyncAcknowledgement> {
    // 1. Idempotency Guard (BR-05)
    const existingAck = await this.verifyIdempotencyToken(batch.idempotencyKey);
    if (existingAck) {
      return existingAck;
    }

    const report = batch.sealedReport;

    // 2. Tamper-Evident Cryptographic Signature Verification (BR-04)
    if (!this.fieldInspection.verifySignatureIntegrity(report)) {
      throw new Error(
        'BR-04 Tamper Detection Alert: Payload hash or bound ClientSignature digest failed cryptographic verification. Sync rejected.'
      );
    }

    // 3. Detect Concurrent Procedure Revision / Site Divergence
    const divergence = await this.detectConcurrentProcedureRevision(
      report.procedureId,
      report.procedureHashUsed,
      report.projectId
    );

    const finalSyncState: SyncStateEnum = divergence.diverged
      ? 'COMMITTED_WITH_CONFLICT_FLAG'
      : 'COMMITTED';

    let conflictRecord: ConflictDiscrepancyRecord | undefined;
    const conflictId = divergence.diverged
      ? `conf-${newUUID().slice(0, 10)}`
      : undefined;

    if (divergence.diverged) {
      const latestProc = divergence.latestProcedure;
      conflictRecord = {
        conflictId: conflictId!,
        signedReportId: report.reportId,
        projectId: report.projectId,
        offlineProcedureId: report.procedureId,
        offlineProcedureHash: report.procedureHashUsed,
        latestServerProcedureId: latestProc?.procedureId ?? report.procedureId,
        latestServerProcedureHash:
          latestProc?.sha256Checksum ?? 'UNAVAILABLE',
        diffSummary:
          divergence.reason ??
          'Concurrent procedure revision detected during offline interval.',
        workingDraftNotes:
          'Bifurcated by SyncConflictResolver (Figure 7.0 Dual-Commit): Signed on-site evidence sealed in Neon PostgreSQL WORM store; PM review required to accept variance or schedule delta re-inspection.',
        status: 'OPEN_PM_REVIEW',
        detectedAt: new Date().toISOString(),
      };
    }

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO inspection_reports (
          report_id, project_id, procedure_id, procedure_version, procedure_hash_used,
          engineer_id, operating_hub, execution_date, sync_state, is_locked_signed_copy,
          evidence_records_json, client_signature_json, payload_hash, idempotency_key,
          conflict_flag, conflict_summary, bifurcated_draft_id
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16)`,
        [
          report.reportId,
          report.projectId,
          report.procedureId,
          report.procedureVersion,
          report.procedureHashUsed,
          report.engineerId,
          report.operatingHub,
          report.executionDate,
          finalSyncState,
          JSON.stringify(report.evidenceRecords),
          JSON.stringify(report.clientSignature),
          report.payloadHash,
          batch.idempotencyKey,
          divergence.diverged,
          conflictRecord?.diffSummary ?? null,
          conflictRecord?.conflictId ?? null,
        ]
      );

      if (conflictRecord) {
        await tx.query(
          `INSERT INTO conflict_discrepancies (
            conflict_id, signed_report_id, project_id, offline_procedure_id,
            offline_procedure_hash, latest_server_procedure_id, latest_server_procedure_hash,
            diff_summary, working_draft_notes, status, detected_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            conflictRecord.conflictId,
            conflictRecord.signedReportId,
            conflictRecord.projectId,
            conflictRecord.offlineProcedureId,
            conflictRecord.offlineProcedureHash,
            conflictRecord.latestServerProcedureId,
            conflictRecord.latestServerProcedureHash,
            conflictRecord.diffSummary,
            conflictRecord.workingDraftNotes,
            conflictRecord.status,
            conflictRecord.detectedAt,
          ]
        );
      }
    });

    // 4. Append immutable receipt to Neon PostgreSQL WORM Merkle Ledger (BR-06)
    const auditReceipt = await this.auditLedger.appendLogEntry({
      eventType: divergence.diverged
        ? 'OFFLINE_CONFLICT_BIFURCATED'
        : 'OFFLINE_SYNC_COMMITTED',
      actorId: report.engineerId,
      actorRole: 'FIELD_ENGINEER',
      hub: report.operatingHub,
      entityType: 'InspectionReport',
      entityId: report.reportId,
      summary: divergence.diverged
        ? `Dual-Commit Bifurcation on ${report.reportId}: sealed signed copy to WORM ledger and opened PM discrepancy ${conflictRecord?.conflictId}.`
        : `Offline signed inspection ${report.reportId} reconciled cleanly and anchored to Neon PostgreSQL WORM ledger.`,
      payloadDigest: report.payloadHash,
    });

    const ack: SyncAcknowledgement = {
      idempotencyKey: batch.idempotencyKey,
      duplicateIgnored: false,
      reportId: report.reportId,
      finalSyncState,
      ledgerReceiptHash: auditReceipt.merkleProof,
      ledgerIndex: auditReceipt.ledgerIndex,
      conflictDetected: divergence.diverged,
      conflictRecord,
    };

    await this.db.query(
      `INSERT INTO sync_idempotency_log (idempotency_key, report_id, ack_json, recorded_at)
       VALUES ($1, $2, $3::jsonb, $4)`,
      [
        batch.idempotencyKey,
        report.reportId,
        JSON.stringify(ack),
        new Date().toISOString(),
      ]
    );

    return ack;
  }

  private mapConflictRow(row: Record<string, unknown>): ConflictDiscrepancyRecord {
    return {
      conflictId: String(row.conflict_id),
      signedReportId: String(row.signed_report_id),
      projectId: String(row.project_id),
      offlineProcedureId: String(row.offline_procedure_id),
      offlineProcedureHash: String(row.offline_procedure_hash),
      latestServerProcedureId: String(row.latest_server_procedure_id),
      latestServerProcedureHash: String(row.latest_server_procedure_hash),
      diffSummary: String(row.diff_summary),
      workingDraftNotes: String(row.working_draft_notes),
      status: row.status as ConflictDiscrepancyRecord['status'],
      detectedAt: String(row.detected_at),
      resolvedBy: row.resolved_by ? String(row.resolved_by) : undefined,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : undefined,
    };
  }

  async listConflictDiscrepancies(): Promise<ConflictDiscrepancyRecord[]> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM conflict_discrepancies ORDER BY detected_at DESC'
    );
    return res.rows.map((r) => this.mapConflictRow(r));
  }

  async resolveConflictDiscrepancy(
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED',
    notes: string,
    actorId: string
  ): Promise<ConflictDiscrepancyRecord> {
    const list = await this.listConflictDiscrepancies();
    const existing = list.find((c) => c.conflictId === conflictId);
    if (!existing) {
      throw new Error(`ConflictDiscrepancyRecord ${conflictId} not found.`);
    }

    const resolvedAt = new Date().toISOString();
    await this.db.query(
      `UPDATE conflict_discrepancies
       SET status = $1, working_draft_notes = $2, resolved_by = $3, resolved_at = $4
       WHERE conflict_id = $5`,
      [resolution, notes, actorId, resolvedAt, conflictId]
    );

    await this.auditLedger.appendLogEntry({
      eventType: 'OFFLINE_SYNC_COMMITTED',
      actorId,
      actorRole: 'PROJECT_MANAGER',
      hub: 'ABERDEEN',
      entityType: 'ConflictDiscrepancyRecord',
      entityId: conflictId,
      summary: `PM resolved bifurcated sync conflict ${conflictId} as ${resolution}.`,
      payloadDigest: sha256Hex(`${conflictId}|${resolution}|${notes}`),
    });

    const updated = await this.listConflictDiscrepancies();
    return updated.find((c) => c.conflictId === conflictId)!;
  }

  async getDelta(_sinceTimestampUTC?: string): Promise<{
    procedures: EngineeringProcedure[];
    projects: ClientProject[];
    conflicts: ConflictDiscrepancyRecord[];
    serverTimeUTC: string;
  }> {
    const [procedures, projects, conflicts] = await Promise.all([
      this.procedureRegistry.listProcedures(false),
      this.fieldInspection.listProjects(),
      this.listConflictDiscrepancies(),
    ]);
    return {
      procedures,
      projects,
      conflicts,
      serverTimeUTC: new Date().toISOString(),
    };
  }
}
