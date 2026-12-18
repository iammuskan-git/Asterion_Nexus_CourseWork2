import type {
  IEvidenceCapture,
  OfflineInspectionBundle,
  SealInspectionInput,
} from '@shared/contracts';
import type {
  ClientProject,
  ClientSignature,
  EvidenceRecord,
  HubLocation,
  InspectionReport,
} from '@shared/domain';
import { computeCanonicalHash, newUUID } from '../utils/crypto';
import { parseJsonb } from '../events/EventBus';
import type { PgDatabaseAdapter } from '../db/neonPostgres';
import type { IdentityAccessComponent } from './IdentityAccessComponent';
import type { ProcedureRegistryComponent } from './ProcedureRegistryComponent';
import type { SpecialistAllocationComponent } from './SpecialistAllocationComponent';

/**
 * «business component» FieldInspectionComponent (Neon PostgreSQL JSONB Edition)
 * Implements IEvidenceCapture (CW1 Table 8 Part B.4, Figure 4.0, Figure 5.0 & BR-04)
 */
export class FieldInspectionComponent implements IEvidenceCapture {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly identityAccess: IdentityAccessComponent,
    private readonly procedureRegistry: ProcedureRegistryComponent,
    private readonly allocationComponent: SpecialistAllocationComponent
  ) {}

  async getProjectById(
    projectId: string,
    requestingUserId?: string
  ): Promise<ClientProject | null> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM projects WHERE project_id = $1',
      [projectId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const project: ClientProject = {
      projectId: String(row.project_id),
      projectCode: String(row.project_code),
      clientName: String(row.client_name),
      confidentialNotes: String(row.confidential_notes),
      siteName: String(row.site_name),
      operatingHub: row.operating_hub as HubLocation,
      regulatoryBody: String(row.regulatory_body),
      clearanceTier: row.clearance_tier as ClientProject['clearanceTier'],
      assignedProcedureId: String(row.assigned_procedure_id),
      turbineOrAssetSpec: String(row.turbine_or_asset_spec),
      metadataLocked: Boolean(row.metadata_locked),
    };

    if (requestingUserId) {
      return this.identityAccess.redactConfidentialMetadata(
        requestingUserId,
        project
      );
    }
    return project;
  }

  async listProjects(requestingUserId?: string): Promise<ClientProject[]> {
    const res = await this.db.query<{ project_id: string }>(
      'SELECT project_id FROM projects ORDER BY project_code ASC'
    );

    const projects: ClientProject[] = [];
    for (const r of res.rows) {
      const p = await this.getProjectById(r.project_id, requestingUserId);
      if (p) projects.push(p);
    }
    return projects;
  }

  async packageOfflineInspectionBundle(
    projectId: string,
    engineerId: string
  ): Promise<OfflineInspectionBundle> {
    const allowed = await this.identityAccess.enforceInformationBarrier(
      engineerId,
      projectId
    );
    if (!allowed) {
      throw new Error(
        `BR-02 Security Barrier: Engineer ${engineerId} lacks clearance to download offline bundle for project ${projectId}.`
      );
    }

    const project = await this.getProjectById(projectId, engineerId);
    if (!project) throw new Error(`Project ${projectId} not found.`);

    const engineer = await this.identityAccess.getUserById(engineerId);
    if (!engineer) throw new Error(`Engineer ${engineerId} not found.`);

    if (new Date(engineer.certExpiryDate).getTime() < Date.now()) {
      throw new Error(
        `BR-03 Certification Lock: Engineer ${engineer.fullName}'s certification expired on ${engineer.certExpiryDate.slice(0, 10)}.`
      );
    }

    const procedure = await this.procedureRegistry.getProcedureById(
      project.assignedProcedureId
    );
    if (!procedure || procedure.status !== 'PUBLISHED') {
      throw new Error(
        `Assigned procedure ${project.assignedProcedureId} is not active/published.`
      );
    }

    const allAllocs = await this.allocationComponent.listAllocations(projectId);
    const activeAllocations = allAllocs.filter(
      (a) => a.distributedLock !== 'RELEASED'
    );

    const packagedAtUTC = new Date().toISOString();
    const authProofDigest = computeCanonicalHash({
      projectId,
      procedureId: procedure.procedureId,
      procedureHash: procedure.sha256Checksum,
      engineerId,
      packagedAtUTC,
    });

    return {
      bundleId: `bundle-${newUUID().slice(0, 12)}`,
      packagedAtUTC,
      project,
      procedure,
      engineer,
      activeAllocations,
      authProofDigest,
    };
  }

  async sealAndVerifyReport(
    input: SealInspectionInput
  ): Promise<InspectionReport> {
    const project = await this.getProjectById(input.projectId);
    if (!project) throw new Error(`Project ${input.projectId} not found.`);

    const procedure = await this.procedureRegistry.getProcedureById(
      input.procedureId
    );
    if (!procedure) throw new Error(`Procedure ${input.procedureId} not found.`);

    if (
      !input.clientSignature.touchCanvasVector ||
      input.clientSignature.touchCanvasVector.length === 0
    ) {
      throw new Error(
        'BR-04 Signature Binding Error: Client touch-canvas stroke vector cannot be empty.'
      );
    }

    const sealedEvidence: EvidenceRecord[] = input.evidenceRecords.map((ev) => {
      const stepDef = procedure.steps.find(
        (s) => s.stepNumber === ev.stepRefNumber
      );

      let withinTolerance = true;
      if (
        stepDef &&
        stepDef.targetValue !== undefined &&
        stepDef.mandatoryTolerance !== undefined
      ) {
        if (ev.measuredReading === null || Number.isNaN(ev.measuredReading)) {
          withinTolerance = false;
        } else {
          const delta = Math.abs(ev.measuredReading - stepDef.targetValue);
          withinTolerance = delta <= stepDef.mandatoryTolerance;
        }
      }

      const evidenceHash = computeCanonicalHash({
        stepRefNumber: ev.stepRefNumber,
        measuredReading: ev.measuredReading,
        notes: ev.notes,
        capturedAt: ev.capturedAt,
      });

      return {
        ...ev,
        evidenceId: `ev-${newUUID().slice(0, 10)}`,
        withinTolerance,
        evidenceHash,
      };
    });

    const payloadHash = computeCanonicalHash({
      projectId: input.projectId,
      procedureId: procedure.procedureId,
      procedureHashUsed: procedure.sha256Checksum,
      engineerId: input.engineerId,
      evidenceHashes: sealedEvidence.map((e) => e.evidenceHash),
    });

    const strokes = input.clientSignature.touchCanvasVector;
    const firstStroke = strokes[0] ?? [];
    const lastStroke = strokes[strokes.length - 1] ?? [];

    const cryptographicDigest = computeCanonicalHash({
      signerName: input.clientSignature.signerName,
      signerRole: input.clientSignature.signerRole,
      signedTimestamp: input.clientSignature.signedTimestamp,
      boundPayloadHash: payloadHash,
      strokeCount: strokes.length,
      firstPoint: firstStroke[0] ?? null,
      lastPoint: lastStroke[lastStroke.length - 1] ?? null,
    });

    const sealedSignature: ClientSignature = {
      ...input.clientSignature,
      signatureId: `sig-${newUUID().slice(0, 10)}`,
      boundPayloadHash: payloadHash,
      cryptographicDigest,
    };

    return {
      reportId: input.reportId ?? `rep-${newUUID().slice(0, 12)}`,
      projectId: project.projectId,
      projectCode: project.projectCode,
      siteName: project.siteName,
      procedureId: procedure.procedureId,
      procedureTitle: procedure.title,
      procedureVersion: procedure.globalVersion,
      procedureHashUsed: procedure.sha256Checksum,
      engineerId: input.engineerId,
      operatingHub: project.operatingHub,
      executionDate: input.executionDate ?? new Date().toISOString(),
      syncState: 'OFFLINE_QUEUED',
      isLockedSignedCopy: true,
      evidenceRecords: sealedEvidence,
      clientSignature: sealedSignature,
      payloadHash,
      idempotencyKey: input.idempotencyKey,
      conflictFlag: false,
    };
  }

  verifySignatureIntegrity(report: InspectionReport): boolean {
    if (!report.clientSignature || !report.isLockedSignedCopy) {
      return false;
    }

    for (const ev of report.evidenceRecords) {
      const expectedEvHash = computeCanonicalHash({
        stepRefNumber: ev.stepRefNumber,
        measuredReading: ev.measuredReading,
        notes: ev.notes,
        capturedAt: ev.capturedAt,
      });
      if (expectedEvHash !== ev.evidenceHash) {
        return false;
      }
    }

    const expectedPayloadHash = computeCanonicalHash({
      projectId: report.projectId,
      procedureId: report.procedureId,
      procedureHashUsed: report.procedureHashUsed,
      engineerId: report.engineerId,
      evidenceHashes: report.evidenceRecords.map((e) => e.evidenceHash),
    });

    if (expectedPayloadHash !== report.payloadHash) {
      return false;
    }

    const sig = report.clientSignature;
    if (sig.boundPayloadHash !== expectedPayloadHash) {
      return false;
    }

    const strokes = sig.touchCanvasVector;
    if (!strokes || strokes.length === 0) return false;
    const firstStroke = strokes[0] ?? [];
    const lastStroke = strokes[strokes.length - 1] ?? [];

    const expectedSigDigest = computeCanonicalHash({
      signerName: sig.signerName,
      signerRole: sig.signerRole,
      signedTimestamp: sig.signedTimestamp,
      boundPayloadHash: expectedPayloadHash,
      strokeCount: strokes.length,
      firstPoint: firstStroke[0] ?? null,
      lastPoint: lastStroke[lastStroke.length - 1] ?? null,
    });

    return expectedSigDigest === sig.cryptographicDigest;
  }

  private mapReportRow(row: Record<string, unknown>): InspectionReport {
    return {
      reportId: String(row.report_id),
      projectId: String(row.project_id),
      projectCode: row.project_code ? String(row.project_code) : undefined,
      siteName: row.site_name ? String(row.site_name) : undefined,
      procedureId: String(row.procedure_id),
      procedureTitle: row.procedure_title
        ? String(row.procedure_title)
        : undefined,
      procedureVersion: String(row.procedure_version),
      procedureHashUsed: String(row.procedure_hash_used),
      engineerId: String(row.engineer_id),
      engineerName: row.engineer_name ? String(row.engineer_name) : undefined,
      operatingHub: row.operating_hub as HubLocation,
      executionDate: String(row.execution_date),
      syncState: row.sync_state as InspectionReport['syncState'],
      isLockedSignedCopy: Boolean(row.is_locked_signed_copy),
      evidenceRecords: parseJsonb(row.evidence_records_json),
      clientSignature: row.client_signature_json
        ? parseJsonb(row.client_signature_json)
        : undefined,
      payloadHash: String(row.payload_hash),
      idempotencyKey: String(row.idempotency_key),
      conflictFlag: Boolean(row.conflict_flag),
      conflictSummary: row.conflict_summary
        ? String(row.conflict_summary)
        : undefined,
      bifurcatedDraftId: row.bifurcated_draft_id
        ? String(row.bifurcated_draft_id)
        : undefined,
    };
  }

  async listInspectionReports(projectId?: string): Promise<InspectionReport[]> {
    const baseSql = `
      SELECT r.*, p.project_code, p.site_name, pr.title AS procedure_title, u.full_name AS engineer_name
      FROM inspection_reports r
      LEFT JOIN projects p ON p.project_id = r.project_id
      LEFT JOIN procedures pr ON pr.procedure_id = r.procedure_id
      LEFT JOIN users u ON u.user_id = r.engineer_id
    `;
    const res = projectId
      ? await this.db.query<Record<string, unknown>>(
          `${baseSql} WHERE r.project_id = $1 ORDER BY r.execution_date DESC`,
          [projectId]
        )
      : await this.db.query<Record<string, unknown>>(
          `${baseSql} ORDER BY r.execution_date DESC`
        );

    return res.rows.map((r) => this.mapReportRow(r));
  }

  async getInspectionReport(
    reportId: string
  ): Promise<InspectionReport | null> {
    const list = await this.listInspectionReports();
    return list.find((r) => r.reportId === reportId) ?? null;
  }
}
