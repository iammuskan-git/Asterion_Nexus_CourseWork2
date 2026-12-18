/**
 * Local Edge Sync Agent — Local Cryptographic Hasher & Idempotent Transaction Generator
 * (CW1 Figure 6.0, BR-04 Signature Binding & BR-05 Offline Idempotency)
 * Computes deterministic SHA-256 digests in the browser matching the server verifier.
 */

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

export function generateIdempotencyKey(): string {
  return `idem-${crypto.randomUUID()}`;
}

export function getOrCreateDeviceId(): string {
  const key = 'asterion_edge_device_id';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = `pwa-edge-${crypto.randomUUID().slice(0, 8)}`;
  localStorage.setItem(key, created);
  return created;
}

export interface RawStepObservationInput {
  stepRefNumber: number;
  stepTitle: string;
  stepKind: 'CORE' | 'VARIANT';
  measuredReading: number | null;
  expectedUnit: string;
  checklistCompleted: boolean;
  notes: string;
  sensorPhotoDataUrl?: string;
}

export interface SealOfflineReportParams {
  project: ClientProject;
  procedure: EngineeringProcedure;
  engineerId: string;
  engineerName: string;
  observations: RawStepObservationInput[];
  signerName: string;
  signerRole: string;
  signerOrg: string;
  strokes: SignatureStrokePoint[][];
  signatureImageDataUrl: string;
}

export async function sealInspectionOffline(
  params: SealOfflineReportParams
): Promise<OfflineSyncBatchPayload> {
  const capturedTimestamp = new Date().toISOString();
  const evidenceRecords: EvidenceRecord[] = [];

  for (const obs of params.observations) {
    const stepDef = params.procedure.steps.find(
      (s) => s.stepNumber === obs.stepRefNumber
    );
    let withinTolerance = true;
    if (
      stepDef &&
      stepDef.targetValue !== undefined &&
      stepDef.mandatoryTolerance !== undefined
    ) {
      if (obs.measuredReading === null || Number.isNaN(obs.measuredReading)) {
        withinTolerance = false;
      } else {
        withinTolerance =
          Math.abs(obs.measuredReading - stepDef.targetValue) <=
          stepDef.mandatoryTolerance;
      }
    }

    const evidenceHash = await sha256HexBrowser(
      canonicalStringify({
        stepRefNumber: obs.stepRefNumber,
        measuredReading: obs.measuredReading,
        notes: obs.notes,
        capturedAt: capturedTimestamp,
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
      capturedAt: capturedTimestamp,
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

  const idempotencyKey = generateIdempotencyKey();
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
    clientDeviceId: getOrCreateDeviceId(),
    transmittedAtUTC: signedTimestamp,
    sealedReport,
  };
}
