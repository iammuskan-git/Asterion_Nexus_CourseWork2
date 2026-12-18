/**
 * Asterion Nexus — Coursework 2 Formal Async Cloud Component Interface Contracts
 * Direct realization of CW1 Section 7.2 Table 8 (Part B: Five Core System Interface Agreements)
 * and Section 7.3 Figure 5.0 (Core System Interfaces Specification Diagram),
 * backed by Neon Serverless PostgreSQL.
 */

import type {
  AuditEventType,
  AuditRecord,
  AuthSession,
  ClientProject,
  ClientSignature,
  ConflictDiscrepancyRecord,
  CoreStep,
  DifferentialPrivacyDashboard,
  EngineeringProcedure,
  EvidenceRecord,
  ForensicDossier,
  HistoricalSnapshot,
  HubLocation,
  InspectionReport,
  ProcedureReview,
  ProcedureStep,
  ResourceAllocation,
  SyncStateEnum,
  ToolEquipment,
  UserProfile,
  UserRole,
  VariantStep,
} from './domain';

/** 1. IIdentityAndAccess (Figure 5.0 & FR-01) */
export interface CredentialsInput {
  email: string;
  roleOverride?: UserRole;
}

export interface IIdentityAndAccess {
  authenticate(creds: CredentialsInput): Promise<AuthSession>;
  verifySessionToken(token: string): Promise<UserProfile | null>;
  checkCurrentAuthority(userId: string, requiredRoles: UserRole[]): Promise<boolean>;
  enforceInformationBarrier(userId: string, projectId: string): Promise<boolean>;
  redactConfidentialMetadata(userId: string, project: ClientProject): Promise<ClientProject>;
  logPrivilegedAction(
    actorId: string,
    role: UserRole,
    actionSummary: string,
    entityId: string
  ): Promise<AuditRecord>;
}

/** 2. IProcedureCatalog / IProcedureRegistry (Table 8 Part B.1 & Figure 5.0 & BR-01) */
export interface CreateProcedureInput {
  title: string;
  globalVersion: string;
  equipmentSpec: string;
  authorId: string;
  authorHub: HubLocation;
  parentProcedureId?: string | null;
  steps: Array<
    | Omit<CoreStep, 'stepId'>
    | Omit<VariantStep, 'stepId' | 'variantId' | 'isWithdrawn'>
  >;
  publishImmediately?: boolean;
}

export interface BranchVariantInput {
  baseProcedureId: string;
  newVersionTag: string;
  regionalHubId: HubLocation;
  approvedByLeadId: string;
  addedVariantSteps: Array<Omit<VariantStep, 'stepId' | 'variantId' | 'isWithdrawn'>>;
}

export interface IProcedureCatalog {
  getPublishedProcedure(
    procedureId: string,
    version?: string
  ): Promise<EngineeringProcedure | null>;
  listProcedures(includeDrafts?: boolean): Promise<EngineeringProcedure[]>;
  submitProposal(input: CreateProcedureInput): Promise<EngineeringProcedure>;
  validateRules(
    steps: ProcedureStep[],
    parentSteps?: ProcedureStep[]
  ): { valid: boolean; violations: string[] };
  branchRegionalVariant(input: BranchVariantInput): Promise<EngineeringProcedure>;
  submitPeerReview(
    procedureId: string,
    review: Omit<ProcedureReview, 'timestamp'>
  ): Promise<EngineeringProcedure>;
  publishApprovedProcedure(
    procedureId: string,
    publisherId: string
  ): Promise<EngineeringProcedure>;
  flagPartnerWithdrawal(
    owningOrganisation: string,
    actorId: string
  ): Promise<{
    affectedProcedures: string[];
    withdrawnStepCount: number;
  }>;
}

/** 3. IResourceManager / ISpecialistAllocation (Table 8 Part B.2 & Figure 5.0 & BR-03) */
export interface ReserveResourceInput {
  projectId: string;
  engineerId: string;
  toolId: string;
  assignmentStart: string;
  assignmentEnd: string;
  requestedBy: string;
}

export interface EligibilityVerificationResult {
  eligible: boolean;
  engineerCertValid: boolean;
  toolCalibrationValid: boolean;
  clearanceValid: boolean;
  noScheduleOverlap: boolean;
  reasons: string[];
}

export interface IResourceManager {
  verifyCertification(
    engineerId: string,
    toolId: string,
    projectId: string,
    assignmentStart: string,
    assignmentEnd: string
  ): Promise<EligibilityVerificationResult>;
  reserveResource(input: ReserveResourceInput): Promise<ResourceAllocation>;
  confirmReservation(
    allocationId: string,
    leaseToken: string,
    actorId: string
  ): Promise<ResourceAllocation>;
  releaseLock(
    allocationId: string,
    actorId: string
  ): Promise<ResourceAllocation>;
  listAllocations(projectId?: string): Promise<ResourceAllocation[]>;
  listEngineers(hub?: HubLocation): Promise<UserProfile[]>;
  listTools(hub?: HubLocation): Promise<ToolEquipment[]>;
}

/** 4. IEvidenceCapture / IFieldInspectionService (Table 8 Part B.4 & Figure 5.0 & BR-04) */
export interface OfflineInspectionBundle {
  bundleId: string;
  packagedAtUTC: string;
  project: ClientProject;
  procedure: EngineeringProcedure;
  engineer: UserProfile;
  activeAllocations: ResourceAllocation[];
  authProofDigest: string;
}

export interface SealInspectionInput {
  reportId?: string;
  projectId: string;
  procedureId: string;
  engineerId: string;
  executionDate?: string;
  idempotencyKey: string;
  evidenceRecords: Array<
    Omit<EvidenceRecord, 'evidenceId' | 'evidenceHash' | 'withinTolerance'>
  >;
  clientSignature: Omit<
    ClientSignature,
    'signatureId' | 'boundPayloadHash' | 'cryptographicDigest'
  >;
}

export interface IEvidenceCapture {
  packageOfflineInspectionBundle(
    projectId: string,
    engineerId: string
  ): Promise<OfflineInspectionBundle>;
  sealAndVerifyReport(input: SealInspectionInput): Promise<InspectionReport>;
  verifySignatureIntegrity(report: InspectionReport): boolean;
  listInspectionReports(projectId?: string): Promise<InspectionReport[]>;
  getInspectionReport(reportId: string): Promise<InspectionReport | null>;
}

/** 5. IOfflineSyncBroker / ISyncConflictResolver (Table 8 Part B.3 & Figure 5.0 & Figure 7.0 & BR-05) */
export interface OfflineSyncBatchPayload {
  idempotencyKey: string;
  clientDeviceId: string;
  transmittedAtUTC: string;
  sealedReport: InspectionReport;
}

export interface SyncAcknowledgement {
  idempotencyKey: string;
  duplicateIgnored: boolean;
  reportId: string;
  finalSyncState: SyncStateEnum;
  ledgerReceiptHash: string;
  ledgerIndex: number;
  conflictDetected: boolean;
  conflictRecord?: ConflictDiscrepancyRecord;
}

export interface IOfflineSyncBroker {
  pushOfflineBatch(batch: OfflineSyncBatchPayload): Promise<SyncAcknowledgement>;
  verifyIdempotencyToken(
    idempotencyKey: string
  ): Promise<SyncAcknowledgement | null>;
  detectConcurrentProcedureRevision(
    procedureId: string,
    usedSha256: string,
    projectId?: string
  ): Promise<{
    diverged: boolean;
    latestProcedure: EngineeringProcedure | null;
    reason?: string;
  }>;
  listConflictDiscrepancies(): Promise<ConflictDiscrepancyRecord[]>;
  resolveConflictDiscrepancy(
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED',
    notes: string,
    actorId: string
  ): Promise<ConflictDiscrepancyRecord>;
  getDelta(sinceTimestampUTC?: string): Promise<{
    procedures: EngineeringProcedure[];
    projects: ClientProject[];
    conflicts: ConflictDiscrepancyRecord[];
    serverTimeUTC: string;
  }>;
}

/** 6. IAuditLedger / IAuditProvenanceService (Table 8 Part B.5 & Figure 5.0 & BR-06) */
export interface AppendAuditEventInput {
  eventType: AuditEventType;
  actorId: string;
  actorRole: UserRole;
  hub: HubLocation;
  entityType: string;
  entityId: string;
  summary: string;
  payloadDigest: string;
}

export interface IAuditLedger {
  appendLogEntry(event: AppendAuditEventInput): Promise<AuditRecord>;
  verifyProof(transactionUUID: string): Promise<{
    valid: boolean;
    record: AuditRecord | null;
    recomputedMerkleProof: string;
    chainIntact: boolean;
  }>;
  verifyEntireChain(): Promise<{
    valid: boolean;
    checkedCount: number;
    brokenAtIndex?: number;
    genesisHash: string;
    headHash: string;
  }>;
  reconstructHistoricalSnapshot(
    reportId: string,
    atTimestamp?: string
  ): Promise<HistoricalSnapshot>;
  generateDossier(projectId: string, actorId: string): Promise<ForensicDossier>;
  listAuditRecords(limit?: number, entityId?: string): Promise<AuditRecord[]>;
}

/** 7. IGovernanceAnalytics (Figure 5.0 & FR-08 & BR-02) */
export interface IGovernanceAnalytics {
  generateDifferentialPrivacyDashboard(
    requestingUserId: string,
    epsilon: number
  ): Promise<DifferentialPrivacyDashboard>;
}
