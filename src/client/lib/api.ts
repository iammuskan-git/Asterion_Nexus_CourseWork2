import type {
  AuditRecord,
  AuthSession,
  ClientProject,
  ConflictDiscrepancyRecord,
  DifferentialPrivacyDashboard,
  EngineeringProcedure,
  ForensicDossier,
  HistoricalSnapshot,
  HubDemographic,
  InspectionReport,
  ResourceAllocation,
  ToolEquipment,
  UserProfile,
} from '@shared/domain';
import type {
  BranchVariantInput,
  CreateProcedureInput,
  EligibilityVerificationResult,
  OfflineInspectionBundle,
  OfflineSyncBatchPayload,
  SyncAcknowledgement,
} from '@shared/contracts';

const TOKEN_KEY = 'asterion_jwt_token';
let simulatedOffline = false;

export function setOfflineMode(offline: boolean) {
  simulatedOffline = offline;
}

export function isOfflineNow(): boolean {
  return simulatedOffline || !navigator.onLine;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  allowWhenOffline = false
): Promise<T> {
  if (!allowWhenOffline && isOfflineNow()) {
    throw new Error('You are offline. Changes are saved locally until you reconnect.');
  }

  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`/api${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export const api = {
  getHealth: () =>
    request<{
      status: string;
      wormChainValid: boolean;
      ledgerBlockCount: number;
      hubs: HubDemographic[];
    }>('/health', {}, true),

  listPersonas: () =>
    request<{ personas: UserProfile[] }>('/auth/personas', {}, true),

  async login(email: string): Promise<AuthSession> {
    const session = await request<AuthSession>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email }) },
      true
    );
    setToken(session.token);
    return session;
  },

  listProjects: () => request<{ projects: ClientProject[] }>('/projects'),
  listProcedures: () => request<{ procedures: EngineeringProcedure[] }>('/procedures'),

  createProcedure: (
    input: Omit<CreateProcedureInput, 'authorId'>,
    bypassOffline = false
  ) =>
    request<{ procedure: EngineeringProcedure }>(
      '/procedures',
      { method: 'POST', body: JSON.stringify(input) },
      bypassOffline
    ),

  branchVariant: (
    procedureId: string,
    input: Omit<BranchVariantInput, 'baseProcedureId' | 'approvedByLeadId'>,
    bypassOffline = false
  ) =>
    request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/branch`,
      { method: 'POST', body: JSON.stringify(input) },
      bypassOffline
    ),

  reviewProcedure: (
    procedureId: string,
    decision: 'APPROVED' | 'CHANGES_REQUESTED',
    comment: string
  ) =>
    request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/review`,
      { method: 'POST', body: JSON.stringify({ decision, comment }) }
    ),

  publishProcedure: (procedureId: string) =>
    request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/publish`,
      { method: 'POST' }
    ),

  withdrawPartnerIp: (owningOrganisation: string) =>
    request<{ affectedProcedures: string[]; withdrawnStepCount: number }>(
      '/procedures/partner-withdrawal',
      { method: 'POST', body: JSON.stringify({ owningOrganisation }) }
    ),

  listEngineers: () => request<{ engineers: UserProfile[] }>('/resources/engineers'),
  listTools: () => request<{ tools: ToolEquipment[] }>('/resources/tools'),
  listAllocations: () =>
    request<{ allocations: ResourceAllocation[] }>('/resources/allocations'),

  verifyResource: (input: {
    engineerId: string;
    toolId: string;
    projectId: string;
    assignmentStart: string;
    assignmentEnd: string;
  }) =>
    request<EligibilityVerificationResult>('/resources/verify', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  reserveResource: (input: {
    projectId: string;
    engineerId: string;
    toolId: string;
    assignmentStart: string;
    assignmentEnd: string;
  }) =>
    request<{ allocation: ResourceAllocation }>('/resources/reserve', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  confirmAllocation: (allocationId: string, leaseToken: string) =>
    request<{ allocation: ResourceAllocation }>(
      `/resources/allocations/${allocationId}/confirm`,
      { method: 'POST', body: JSON.stringify({ leaseToken }) }
    ),

  releaseAllocation: (allocationId: string) =>
    request<{ allocation: ResourceAllocation }>(
      `/resources/allocations/${allocationId}/release`,
      { method: 'POST' }
    ),

  downloadBundle: (projectId: string) =>
    request<{ bundle: OfflineInspectionBundle }>(`/inspections/bundle/${projectId}`),

  listInspections: () => request<{ reports: InspectionReport[] }>('/inspections'),

  pushSyncBatch: (batch: OfflineSyncBatchPayload) =>
    request<{ ack: SyncAcknowledgement }>('/sync/push', {
      method: 'POST',
      body: JSON.stringify(batch),
    }),

  listConflicts: () =>
    request<{ conflicts: ConflictDiscrepancyRecord[] }>('/sync/conflicts'),

  resolveConflict: (
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED',
    notes: string
  ) =>
    request<{ conflict: ConflictDiscrepancyRecord }>(
      `/sync/conflicts/${conflictId}/resolve`,
      { method: 'POST', body: JSON.stringify({ resolution, notes }) }
    ),

  getAuditLedger: () =>
    request<{
      records: AuditRecord[];
      chainStatus: {
        valid: boolean;
        checkedCount: number;
        genesisHash: string;
        headHash: string;
      };
    }>('/audit/ledger'),

  getSnapshot: (reportId: string) =>
    request<{ snapshot: HistoricalSnapshot }>(`/audit/snapshot/${reportId}`),

  getDossier: (projectId: string) =>
    request<{ dossier: ForensicDossier }>(`/audit/dossier/${projectId}`),

  getPrivacyDashboard: (epsilon: number) =>
    request<{ dashboard: DifferentialPrivacyDashboard }>(
      `/analytics/privacy-dashboard?epsilon=${epsilon}`
    ),

  resetPrivacyBudget: () =>
    request<{ reset: boolean }>('/analytics/reset-budget', { method: 'POST' }),
};
