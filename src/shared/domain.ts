/**
 * Asterion Nexus — Coursework 2 Shared Domain & Type Model
 * Direct software realization of CW1 Figure 2.0 (Business Concepts Model)
 * and Figure 4.0 (Refactored Type Model).
 */

export type HubLocation =
  | 'ABERDEEN'
  | 'HOUSTON'
  | 'SINGAPORE'
  | 'STAVANGER'
  | 'PERTH';

export interface HubDemographic {
  hubId: HubLocation;
  displayName: string;
  engineeringFocus: string;
  fieldStaffCount: number;
  activeProjectsCount: number;
  coordinates: string;
}

export const GLOBAL_HUBS: Record<HubLocation, HubDemographic> = {
  ABERDEEN: {
    hubId: 'ABERDEEN',
    displayName: 'Aberdeen Hub (UK North Sea)',
    engineeringFocus: 'Offshore Wind & Subsea Systems',
    fieldStaffCount: 65,
    activeProjectsCount: 18,
    coordinates: '57.1497° N, 2.0943° W',
  },
  HOUSTON: {
    hubId: 'HOUSTON',
    displayName: 'Houston Hub (Gulf of Mexico)',
    engineeringFocus: 'Deepwater Drilling & High-Pressure Systems',
    fieldStaffCount: 85,
    activeProjectsCount: 24,
    coordinates: '29.7604° N, 95.3698° W',
  },
  SINGAPORE: {
    hubId: 'SINGAPORE',
    displayName: 'Singapore Hub (APAC Marine)',
    engineeringFocus: 'Floating Production & Marine Calibration',
    fieldStaffCount: 45,
    activeProjectsCount: 12,
    coordinates: '1.3521° N, 103.8198° E',
  },
  STAVANGER: {
    hubId: 'STAVANGER',
    displayName: 'Stavanger Hub (Norwegian Continental Shelf)',
    engineeringFocus: 'Arctic Drilling & Environmental Safeguards',
    fieldStaffCount: 40,
    activeProjectsCount: 10,
    coordinates: '58.9700° N, 5.7331° E',
  },
  PERTH: {
    hubId: 'PERTH',
    displayName: 'Perth Hub (Western Australia)',
    engineeringFocus: 'LNG Infrastructure & Remote Operations',
    fieldStaffCount: 35,
    activeProjectsCount: 8,
    coordinates: '31.9505° S, 115.8605° E',
  },
};

export type UserRole =
  | 'FIELD_ENGINEER'
  | 'PROJECT_MANAGER'
  | 'LEAD_SPECIALIST'
  | 'AUDITOR'
  | 'CLIENT_REP'
  | 'DIRECTOR';

export type ClearanceTier =
  | 'TIER_1_STANDARD'
  | 'TIER_2_CONFIDENTIAL'
  | 'TIER_3_PROPRIETARY_QUARANTINE';

export type ProcedureState =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'PUBLISHED'
  | 'WITHDRAWN_LEGAL_HOLD';

export type LockEnum =
  | 'LEASE_PENDING'
  | 'CONFIRMED_LOCKED'
  | 'RELEASED';

export type SyncStateEnum =
  | 'DRAFT'
  | 'OFFLINE_QUEUED'
  | 'COMMITTED'
  | 'COMMITTED_WITH_CONFLICT_FLAG';

export type AuditEventType =
  | 'AUTH_SESSION_ISSUED'
  | 'PRIVILEGED_BARRIER_CHECK'
  | 'PROCEDURE_PUBLISHED'
  | 'PROCEDURE_VARIANT_BRANCHED'
  | 'PARTNER_IP_WITHDRAWAL'
  | 'RESOURCE_LEASE_LOCKED'
  | 'RESOURCE_RESERVATION_CONFIRMED'
  | 'RESOURCE_LOCK_RELEASED'
  | 'INSPECTION_SEALED'
  | 'OFFLINE_SYNC_COMMITTED'
  | 'OFFLINE_CONFLICT_BIFURCATED'
  | 'DP_ANALYTICS_QUERY';

/** «core» Employee & «resource» FieldEngineer (Figures 2.0 & 4.0) */
export interface UserProfile {
  userId: string;
  legacyRefId: string;
  fullName: string;
  email: string;
  role: UserRole;
  homeHub: HubLocation;
  competencyTier: string;
  certName: string;
  certValidFrom: string;
  certExpiryDate: string;
  verifiedByHR: boolean;
  clearanceTier: ClearanceTier;
  permittedProjectIds: string[];
}

export interface AuthSession {
  token: string;
  issuedAt: string;
  expiresAt: string;
  user: UserProfile;
}

/** «domain-concept» ClientProject (Figure 2.0) */
export interface ClientProject {
  projectId: string;
  projectCode: string;
  clientName: string;
  confidentialNotes: string;
  siteName: string;
  operatingHub: HubLocation;
  regulatoryBody: string;
  clearanceTier: ClearanceTier;
  assignedProcedureId: string;
  turbineOrAssetSpec: string;
  metadataLocked: boolean;
  redacted?: boolean;
}

/** «abstract-concept» ProcedureStep -> «specialization» CoreStep & VariantStep */
export interface ProcedureStepBase {
  stepId: string;
  stepNumber: number;
  title: string;
  instruction: string;
  safetyCritical: boolean;
  expectedUnit: string;
}

export interface CoreStep extends ProcedureStepBase {
  kind: 'CORE';
  invariantRuleId: string;
  immutableLock: true;
  targetValue: number;
  mandatoryTolerance: number;
}

export interface VariantStep extends ProcedureStepBase {
  kind: 'VARIANT';
  variantId: string;
  siteCondition: string;
  regionalHubId: HubLocation;
  approvedByLead: string;
  operatingConditionTags: string[];
  owningOrganisation: string;
  ipLicenseClause: string;
  isWithdrawn: boolean;
  targetValue?: number;
  mandatoryTolerance?: number;
}

export type ProcedureStep = CoreStep | VariantStep;

export interface ProcedureReview {
  reviewerId: string;
  reviewerName: string;
  hub: HubLocation;
  decision: 'APPROVED' | 'CHANGES_REQUESTED';
  comment: string;
  timestamp: string;
}

/** «concept-aggregate» EngineeringProcedure / «core» Procedure */
export interface EngineeringProcedure {
  procedureId: string;
  title: string;
  globalVersion: string;
  status: ProcedureState;
  sha256Checksum: string;
  equipmentSpec: string;
  authorId: string;
  authorHub: HubLocation;
  parentProcedureId: string | null;
  effectiveTimestamp: string;
  steps: ProcedureStep[];
  reviews: ProcedureReview[];
}

/** «resource» ToolEquipment (Figure 2.0) */
export interface ToolEquipment {
  toolId: string;
  name: string;
  serialNumber: string;
  category: string;
  homeHub: HubLocation;
  calibrationDueDate: string;
  torqueAccuracy: string;
  nistCertStatus: boolean;
  wearCycles: number;
  maxSafeWearCycles: number;
}

/** «association-class» ResourceAllocation (Figure 2.0) */
export interface ResourceAllocation {
  allocationId: string;
  projectId: string;
  engineerId: string;
  engineerName?: string;
  toolId: string;
  toolName?: string;
  assignmentStart: string;
  assignmentEnd: string;
  distributedLock: LockEnum;
  leaseToken: string;
  leaseExpiresAt: string;
  clientApproved: boolean;
  createdBy: string;
  createdAt: string;
}

/** «evidence-item» EvidenceRecord (Figure 2.0) */
export interface EvidenceRecord {
  evidenceId: string;
  stepRefNumber: number;
  stepTitle: string;
  stepKind: 'CORE' | 'VARIANT';
  measuredReading: number | null;
  expectedUnit: string;
  withinTolerance: boolean;
  checklistCompleted: boolean;
  notes: string;
  sensorPhotoDataUrl?: string;
  evidenceHash: string;
  capturedAt: string;
}

export interface SignatureStrokePoint {
  x: number;
  y: number;
  t: number;
}

/** «cryptographic-seal» / «value object» ClientSignature (Figures 2.0 & 4.0) */
export interface ClientSignature {
  signatureId: string;
  signerName: string;
  signerRole: string;
  signerOrg: string;
  touchCanvasVector: SignatureStrokePoint[][];
  signatureImageDataUrl: string;
  signedTimestamp: string;
  boundPayloadHash: string;
  cryptographicDigest: string;
}

/** «evidence-aggregate» InspectionReport / «core» InspectionRecord */
export interface InspectionReport {
  reportId: string;
  projectId: string;
  projectCode?: string;
  siteName?: string;
  procedureId: string;
  procedureTitle?: string;
  procedureVersion: string;
  procedureHashUsed: string;
  engineerId: string;
  engineerName?: string;
  operatingHub: HubLocation;
  executionDate: string;
  syncState: SyncStateEnum;
  isLockedSignedCopy: boolean;
  evidenceRecords: EvidenceRecord[];
  clientSignature?: ClientSignature;
  payloadHash: string;
  idempotencyKey: string;
  conflictFlag: boolean;
  conflictSummary?: string;
  bifurcatedDraftId?: string;
}

/** Dual-Commit Bifurcation Working Draft & PM Notification (Figure 7.0) */
export interface ConflictDiscrepancyRecord {
  conflictId: string;
  signedReportId: string;
  projectId: string;
  offlineProcedureId: string;
  offlineProcedureHash: string;
  latestServerProcedureId: string;
  latestServerProcedureHash: string;
  diffSummary: string;
  workingDraftNotes: string;
  status: 'OPEN_PM_REVIEW' | 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED';
  detectedAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

/** «regulatory-entity» AuditRecord (Figure 2.0 & Table 7 BR-06) */
export interface AuditRecord {
  ledgerIndex: number;
  timestampUTC: string;
  transactionUUID: string;
  eventType: AuditEventType;
  actorId: string;
  actorRole: UserRole;
  hub: HubLocation;
  entityType: string;
  entityId: string;
  summary: string;
  payloadDigest: string;
  previousHash: string;
  merkleProof: string;
}

/** «type» HistoricalSnapshot & Court-Defensible Forensic Dossier (Figures 4.0 & 5.0) */
export interface HistoricalSnapshot {
  snapshotId: string;
  queriedTimestamp: string;
  report: InspectionReport;
  exactProcedureAtTime: EngineeringProcedure;
  engineerCertValidAtTime: boolean;
  engineerCertExpiryAtTime: string;
  signatureTamperEvidentValid: boolean;
  ledgerMerkleProof: string;
  chainIntegrityVerified: boolean;
}

export interface ForensicDossier {
  dossierId: string;
  generatedAtUTC: string;
  project: ClientProject;
  chainVerification: {
    valid: boolean;
    totalLedgerBlocksChecked: number;
    genesisHash: string;
    headMerkleHash: string;
  };
  snapshots: HistoricalSnapshot[];
  auditTrail: AuditRecord[];
  dossierDigestSHA256: string;
}

/** Differential Privacy & Cross-Hub Reuse Analytics (FR-08 & Figure 5.0) */
export interface HubReuseMetric {
  hub: HubLocation;
  hubDisplayName: string;
  authoredProceduresCount: number;
  crossHubVariantsAdopted: number;
  verifiedReuseScore: number;
  budgetIncentiveGBP: number;
  noisyInspectionCount: number;
  laplaceNoiseApplied: number;
}

export interface ToolWearPrivacyMetric {
  category: string;
  noisyMeanWearPct: number;
  noisyActiveToolsCount: number;
  calibrationCompliancePct: number;
}

export interface DifferentialPrivacyDashboard {
  generatedAt: string;
  requestingUserId: string;
  epsilonUsed: number;
  remainingPrivacyBudget: number;
  queryAllowed: boolean;
  antiInferenceWarning?: string;
  ipQuarantineEnforced: true;
  hubMetrics: HubReuseMetric[];
  toolWearMetrics: ToolWearPrivacyMetric[];
}
