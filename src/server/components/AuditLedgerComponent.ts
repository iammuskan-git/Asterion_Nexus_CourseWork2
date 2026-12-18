import type { AppendAuditEventInput, IAuditLedger } from '@shared/contracts';
import type {
  AuditEventType,
  AuditRecord,
  ClientProject,
  EngineeringProcedure,
  ForensicDossier,
  HistoricalSnapshot,
  HubLocation,
  InspectionReport,
  UserRole,
} from '@shared/domain';
import { computeCanonicalHash, newUUID, sha256Hex } from '../utils/crypto';
import { parseJsonb, type DomainEventBus } from '../events/EventBus';
import type { PgDatabaseAdapter } from '../db/neonPostgres';

interface AuditRow {
  ledger_index: number | string;
  timestamp_utc: string;
  transaction_uuid: string;
  event_type: AuditEventType;
  actor_id: string;
  actor_role: UserRole;
  hub: HubLocation;
  entity_type: string;
  entity_id: string;
  summary: string;
  payload_digest: string;
  previous_hash: string;
  merkle_proof: string;
}

/**
 * «business component» AuditLedgerComponent (Neon Serverless PostgreSQL WORM Edition)
 * Implements IAuditLedger (CW1 Table 8 Part B.5, Figure 4.0, Figure 5.0 & BR-06)
 */
export class AuditLedgerComponent implements IAuditLedger {
  constructor(
    private readonly db: PgDatabaseAdapter,
    eventBus?: DomainEventBus
  ) {
    if (eventBus) {
      eventBus.subscribe('audit:append', async (event) => {
        await this.appendLogEntry(event);
      });
    }
  }

  private mapRow(row: AuditRow): AuditRecord {
    return {
      ledgerIndex: Number(row.ledger_index),
      timestampUTC: row.timestamp_utc,
      transactionUUID: row.transaction_uuid,
      eventType: row.event_type,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      hub: row.hub,
      entityType: row.entity_type,
      entityId: row.entity_id,
      summary: row.summary,
      payloadDigest: row.payload_digest,
      previousHash: row.previous_hash,
      merkleProof: row.merkle_proof,
    };
  }

  private computeMerkleBlockHash(
    ledgerIndex: number,
    timestampUTC: string,
    transactionUUID: string,
    previousHash: string,
    payloadDigest: string
  ): string {
    return sha256Hex(
      `${ledgerIndex}|${timestampUTC}|${transactionUUID}|${previousHash}|${payloadDigest}`
    );
  }

  async appendLogEntry(event: AppendAuditEventInput): Promise<AuditRecord> {
    return this.db.withTransaction(async (tx) => {
      // Serialize concurrent cloud writers so ledger_index & previous_hash form a strict Merkle chain
      await tx.query('LOCK TABLE audit_records IN EXCLUSIVE MODE');

      const lastRes = await tx.query<{
        ledger_index: number | string;
        merkle_proof: string;
      }>(
        'SELECT ledger_index, merkle_proof FROM audit_records ORDER BY ledger_index DESC LIMIT 1'
      );
      const lastRow = lastRes.rows[0];

      const nextIndex = lastRow ? Number(lastRow.ledger_index) + 1 : 1;
      const previousHash = lastRow ? lastRow.merkle_proof : '0'.repeat(64);
      const timestampUTC = new Date().toISOString();
      const transactionUUID = `tx-${newUUID()}`;
      const merkleProof = this.computeMerkleBlockHash(
        nextIndex,
        timestampUTC,
        transactionUUID,
        previousHash,
        event.payloadDigest
      );

      await tx.query(
        `INSERT INTO audit_records (
          ledger_index, timestamp_utc, transaction_uuid, event_type,
          actor_id, actor_role, hub, entity_type, entity_id,
          summary, payload_digest, previous_hash, merkle_proof
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          nextIndex,
          timestampUTC,
          transactionUUID,
          event.eventType,
          event.actorId,
          event.actorRole,
          event.hub,
          event.entityType,
          event.entityId,
          event.summary,
          event.payloadDigest,
          previousHash,
          merkleProof,
        ]
      );

      return {
        ledgerIndex: nextIndex,
        timestampUTC,
        transactionUUID,
        eventType: event.eventType,
        actorId: event.actorId,
        actorRole: event.actorRole,
        hub: event.hub,
        entityType: event.entityType,
        entityId: event.entityId,
        summary: event.summary,
        payloadDigest: event.payloadDigest,
        previousHash,
        merkleProof,
      };
    });
  }

  async verifyProof(transactionUUID: string): Promise<{
    valid: boolean;
    record: AuditRecord | null;
    recomputedMerkleProof: string;
    chainIntact: boolean;
  }> {
    const res = await this.db.query<AuditRow>(
      'SELECT * FROM audit_records WHERE transaction_uuid = $1',
      [transactionUUID]
    );
    const row = res.rows[0];

    if (!row) {
      return {
        valid: false,
        record: null,
        recomputedMerkleProof: '',
        chainIntact: false,
      };
    }

    const record = this.mapRow(row);
    const recomputed = this.computeMerkleBlockHash(
      record.ledgerIndex,
      record.timestampUTC,
      record.transactionUUID,
      record.previousHash,
      record.payloadDigest
    );
    const chainCheck = await this.verifyEntireChain();

    return {
      valid: recomputed === record.merkleProof && chainCheck.valid,
      record,
      recomputedMerkleProof: recomputed,
      chainIntact: chainCheck.valid,
    };
  }

  async verifyEntireChain(): Promise<{
    valid: boolean;
    checkedCount: number;
    brokenAtIndex?: number;
    genesisHash: string;
    headHash: string;
  }> {
    const res = await this.db.query<AuditRow>(
      'SELECT * FROM audit_records ORDER BY ledger_index ASC'
    );
    const rows = res.rows;

    let expectedPrev = '0'.repeat(64);
    let genesisHash = expectedPrev;
    let headHash = expectedPrev;

    for (let i = 0; i < rows.length; i++) {
      const r = this.mapRow(rows[i]);
      const recomputed = this.computeMerkleBlockHash(
        r.ledgerIndex,
        r.timestampUTC,
        r.transactionUUID,
        r.previousHash,
        r.payloadDigest
      );
      if (r.previousHash !== expectedPrev || r.merkleProof !== recomputed) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtIndex: r.ledgerIndex,
          genesisHash,
          headHash,
        };
      }
      if (i === 0) genesisHash = r.merkleProof;
      headHash = r.merkleProof;
      expectedPrev = r.merkleProof;
    }

    return {
      valid: true,
      checkedCount: rows.length,
      genesisHash,
      headHash,
    };
  }

  async reconstructHistoricalSnapshot(
    reportId: string,
    atTimestamp?: string
  ): Promise<HistoricalSnapshot> {
    const repRes = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM inspection_reports WHERE report_id = $1',
      [reportId]
    );
    const repRow = repRes.rows[0];

    if (!repRow) {
      throw new Error(
        `InspectionReport ${reportId} not found for snapshot reconstruction.`
      );
    }

    const report: InspectionReport = {
      reportId: String(repRow.report_id),
      projectId: String(repRow.project_id),
      procedureId: String(repRow.procedure_id),
      procedureVersion: String(repRow.procedure_version),
      procedureHashUsed: String(repRow.procedure_hash_used),
      engineerId: String(repRow.engineer_id),
      operatingHub: repRow.operating_hub as HubLocation,
      executionDate: String(repRow.execution_date),
      syncState: repRow.sync_state as InspectionReport['syncState'],
      isLockedSignedCopy: Boolean(repRow.is_locked_signed_copy),
      evidenceRecords: parseJsonb(repRow.evidence_records_json),
      clientSignature: repRow.client_signature_json
        ? parseJsonb(repRow.client_signature_json)
        : undefined,
      payloadHash: String(repRow.payload_hash),
      idempotencyKey: String(repRow.idempotency_key),
      conflictFlag: Boolean(repRow.conflict_flag),
      conflictSummary: repRow.conflict_summary
        ? String(repRow.conflict_summary)
        : undefined,
      bifurcatedDraftId: repRow.bifurcated_draft_id
        ? String(repRow.bifurcated_draft_id)
        : undefined,
    };

    const procRes = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM procedures WHERE procedure_id = $1',
      [report.procedureId]
    );
    const procRow = procRes.rows[0];

    if (!procRow) {
      throw new Error(`Historical procedure ${report.procedureId} not found.`);
    }

    const procedure: EngineeringProcedure = {
      procedureId: String(procRow.procedure_id),
      title: String(procRow.title),
      globalVersion: String(procRow.global_version),
      status: procRow.status as EngineeringProcedure['status'],
      sha256Checksum: String(procRow.sha256_checksum),
      equipmentSpec: String(procRow.equipment_spec),
      authorId: String(procRow.author_id),
      authorHub: procRow.author_hub as HubLocation,
      parentProcedureId: procRow.parent_procedure_id
        ? String(procRow.parent_procedure_id)
        : null,
      effectiveTimestamp: String(procRow.effective_timestamp),
      steps: parseJsonb(procRow.steps_json),
      reviews: parseJsonb(procRow.reviews_json),
    };

    const engRes = await this.db.query<{
      cert_expiry_date: string;
      cert_valid_from: string;
    }>(
      'SELECT cert_expiry_date, cert_valid_from FROM users WHERE user_id = $1',
      [report.engineerId]
    );
    const engRow = engRes.rows[0];

    const evalTime = new Date(atTimestamp ?? report.executionDate).getTime();
    const certValid = engRow
      ? evalTime >= new Date(engRow.cert_valid_from).getTime() &&
        evalTime <= new Date(engRow.cert_expiry_date).getTime()
      : false;

    const recomputedPayloadHash = computeCanonicalHash({
      projectId: report.projectId,
      procedureId: report.procedureId,
      procedureHashUsed: report.procedureHashUsed,
      engineerId: report.engineerId,
      evidenceHashes: report.evidenceRecords.map((e) => e.evidenceHash),
    });

    const sig = report.clientSignature;
    const signatureValid = Boolean(
      sig &&
        sig.boundPayloadHash === recomputedPayloadHash &&
        recomputedPayloadHash === report.payloadHash
    );

    const ledgerRes = await this.db.query<{ merkle_proof: string }>(
      'SELECT merkle_proof FROM audit_records WHERE entity_id = $1 ORDER BY ledger_index DESC LIMIT 1',
      [report.reportId]
    );
    const chain = await this.verifyEntireChain();

    return {
      snapshotId: `snap-${newUUID()}`,
      queriedTimestamp: atTimestamp ?? report.executionDate,
      report,
      exactProcedureAtTime: procedure,
      engineerCertValidAtTime: certValid,
      engineerCertExpiryAtTime: engRow?.cert_expiry_date ?? 'UNKNOWN',
      signatureTamperEvidentValid: signatureValid,
      ledgerMerkleProof: ledgerRes.rows[0]?.merkle_proof ?? chain.headHash,
      chainIntegrityVerified: chain.valid,
    };
  }

  async generateDossier(
    projectId: string,
    _actorId: string
  ): Promise<ForensicDossier> {
    const projRes = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM projects WHERE project_id = $1',
      [projectId]
    );
    const projRow = projRes.rows[0];

    if (!projRow) {
      throw new Error(`Project ${projectId} not found.`);
    }

    const project: ClientProject = {
      projectId: String(projRow.project_id),
      projectCode: String(projRow.project_code),
      clientName: String(projRow.client_name),
      confidentialNotes: '[SEALED REGULATORY FORENSIC EXTRACT]',
      siteName: String(projRow.site_name),
      operatingHub: projRow.operating_hub as HubLocation,
      regulatoryBody: String(projRow.regulatory_body),
      clearanceTier: projRow.clearance_tier as ClientProject['clearanceTier'],
      assignedProcedureId: String(projRow.assigned_procedure_id),
      turbineOrAssetSpec: String(projRow.turbine_or_asset_spec),
      metadataLocked: Boolean(projRow.metadata_locked),
    };

    const repRes = await this.db.query<{ report_id: string }>(
      'SELECT report_id FROM inspection_reports WHERE project_id = $1 ORDER BY execution_date DESC',
      [projectId]
    );

    const snapshots: HistoricalSnapshot[] = [];
    for (const r of repRes.rows) {
      snapshots.push(await this.reconstructHistoricalSnapshot(r.report_id));
    }

    const chain = await this.verifyEntireChain();
    const auditTrail = await this.listAuditRecords(100);
    const generatedAtUTC = new Date().toISOString();

    const dossierCore = {
      projectId: project.projectId,
      generatedAtUTC,
      headMerkleHash: chain.headHash,
      snapshotHashes: snapshots.map((s) => s.report.payloadHash),
    };

    return {
      dossierId: `dossier-${newUUID()}`,
      generatedAtUTC,
      project,
      chainVerification: {
        valid: chain.valid,
        totalLedgerBlocksChecked: chain.checkedCount,
        genesisHash: chain.genesisHash,
        headMerkleHash: chain.headHash,
      },
      snapshots,
      auditTrail,
      dossierDigestSHA256: computeCanonicalHash(dossierCore),
    };
  }

  async listAuditRecords(
    limit = 100,
    entityId?: string
  ): Promise<AuditRecord[]> {
    const res = entityId
      ? await this.db.query<AuditRow>(
          'SELECT * FROM audit_records WHERE entity_id = $1 ORDER BY ledger_index DESC LIMIT $2',
          [entityId, limit]
        )
      : await this.db.query<AuditRow>(
          'SELECT * FROM audit_records ORDER BY ledger_index DESC LIMIT $1',
          [limit]
        );

    return res.rows.map((r) => this.mapRow(r));
  }
}
