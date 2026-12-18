import { canonicalStringify, sha256HexBrowser } from '@shared/cryptoUtils';
import type {
  ClientProject,
  ClientSignature,
  EngineeringProcedure,
  EvidenceRecord,
  InspectionReport,
  SignatureStrokePoint,
} from '@shared/domain';
import type { OfflineSyncBatchPayload } from '@shared/contracts';

export interface StepDraft {
  stepRefNumber: number;
  stepTitle: string;
  stepKind: 'CORE' | 'VARIANT';
  measuredReading: number | null;
  expectedUnit: string;
  checklistCompleted: boolean;
  notes: string;
  sensorPhotoDataUrl?: string;
}

export interface SealParams {
  project: ClientProject;
  procedure: EngineeringProcedure;
  engineerId: string;
  engineerName: string;
  observations: StepDraft[];
  signerName: string;
  signerRole: string;
  signerOrg: string;
  strokes: SignatureStrokePoint[][];
  signatureImageDataUrl: string;
}

function getDeviceId(): string {
  const key = 'asterion_edge_device_id';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const id = `device-${crypto.randomUUID().slice(0, 8)}`;
  localStorage.setItem(key, id);
  return id;
}

// Seals observations + signature strokes with SHA-256 so the server can detect tampering.
export async function sealInspectionOffline(
  params: SealParams
): Promise<OfflineSyncBatchPayload> {
  const now = new Date().toISOString();
  const evidenceRecords: EvidenceRecord[] = [];

  for (const obs of params.observations) {
    const step = params.procedure.steps.find((s) => s.stepNumber === obs.stepRefNumber);
    let withinTolerance = true;
    if (step && step.targetValue !== undefined && step.mandatoryTolerance !== undefined) {
      withinTolerance =
        obs.measuredReading !== null &&
        !Number.isNaN(obs.measuredReading) &&
        Math.abs(obs.measuredReading - step.targetValue) <= step.mandatoryTolerance;
    }

    const evidenceHash = await sha256HexBrowser(
      canonicalStringify({
        stepRefNumber: obs.stepRefNumber,
        measuredReading: obs.measuredReading,
        notes: obs.notes,
        capturedAt: now,
      })
    );

    evidenceRecords.push({
      evidenceId: `ev-${crypto.randomUUID().slice(0, 10)}`,
      stepRefNumber: obs.stepRefNumber,
      stepTitle: obs.stepTitle,
      stepKind: obs.stepKind,
      measuredReading: obs.measuredReading,
      expectedUnit: obs.expectedUnit,
      withinTolerance,
      checklistCompleted: obs.checklistCompleted,
      notes: obs.notes,
      sensorPhotoDataUrl: obs.sensorPhotoDataUrl,
      evidenceHash,
      capturedAt: now,
    });
  }

  const payloadHash = await sha256HexBrowser(
    canonicalStringify({
      projectId: params.project.projectId,
      procedureId: params.procedure.procedureId,
      procedureHashUsed: params.procedure.sha256Checksum,
      engineerId: params.engineerId,
      evidenceHashes: evidenceRecords.map((e) => e.evidenceHash),
    })
  );

  const signedTimestamp = new Date().toISOString();
  const firstStroke = params.strokes[0] ?? [];
  const lastStroke = params.strokes[params.strokes.length - 1] ?? [];

  const cryptographicDigest = await sha256HexBrowser(
    canonicalStringify({
      signerName: params.signerName,
      signerRole: params.signerRole,
      signedTimestamp,
      boundPayloadHash: payloadHash,
      strokeCount: params.strokes.length,
      firstPoint: firstStroke[0] ?? null,
      lastPoint: lastStroke[lastStroke.length - 1] ?? null,
    })
  );

  const clientSignature: ClientSignature = {
    signatureId: `sig-${crypto.randomUUID().slice(0, 10)}`,
    signerName: params.signerName,
    signerRole: params.signerRole,
    signerOrg: params.signerOrg,
    touchCanvasVector: params.strokes,
    signatureImageDataUrl: params.signatureImageDataUrl,
    signedTimestamp,
    boundPayloadHash: payloadHash,
    cryptographicDigest,
  };

  const idempotencyKey = `idem-${crypto.randomUUID()}`;
  const sealedReport: InspectionReport = {
    reportId: `rep-${crypto.randomUUID().slice(0, 12)}`,
    projectId: params.project.projectId,
    projectCode: params.project.projectCode,
    siteName: params.project.siteName,
    procedureId: params.procedure.procedureId,
    procedureTitle: params.procedure.title,
    procedureVersion: params.procedure.globalVersion,
    procedureHashUsed: params.procedure.sha256Checksum,
    engineerId: params.engineerId,
    engineerName: params.engineerName,
    operatingHub: params.project.operatingHub,
    executionDate: signedTimestamp,
    syncState: 'OFFLINE_QUEUED',
    isLockedSignedCopy: true,
    evidenceRecords,
    clientSignature,
    payloadHash,
    idempotencyKey,
    conflictFlag: false,
  };

  return {
    idempotencyKey,
    clientDeviceId: getDeviceId(),
    transmittedAtUTC: signedTimestamp,
    sealedReport,
  };
}
