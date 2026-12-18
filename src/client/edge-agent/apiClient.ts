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

const TOKEN_STORAGE_KEY = 'asterion_jwt_token';

class AsterionApiClient {
  private simulatedOffshoreOffline = false;

  setSimulatedOffline(offline: boolean): void {
    this.simulatedOffshoreOffline = offline;
  }

  isEffectiveOffline(): boolean {
    return this.simulatedOffshoreOffline || !navigator.onLine;
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  }

  setToken(token: string | null): void {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    bypassSimulatedOffline = false
  ): Promise<T> {
    if (!bypassSimulatedOffline && this.isEffectiveOffline()) {
      throw new Error(
        'OFFSHORE_AIRGAP_ACTIVE: Satellite link unavailable. Operating from AES-256-GCM IndexedDB local vault.'
      );
    }

    const headers = new Headers(init.headers);
    headers.set('Content-Type', 'application/json');
    const token = this.getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`/api${path}`, {
      ...init,
      headers,
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        body.message || body.error || `API Error (${res.status})`
      );
    }
    return body as T;
  }

  getHealth() {
    return this.request<{
      status: string;
      wormChainValid: boolean;
      ledgerBlockCount: number;
      hubs: HubDemographic[];
    }>('/health', {}, true);
  }

  listPersonas() {
    return this.request<{ personas: UserProfile[] }>(
      '/auth/personas',
      {},
      true
    );
  }

  async login(email: string): Promise<AuthSession> {
    const session = await this.request<AuthSession>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
      true
    );
    this.setToken(session.token);
    return session;
  }

  listProjects() {
    return this.request<{ projects: ClientProject[] }>('/projects');
  }

  listProcedures() {
    return this.request<{ procedures: EngineeringProcedure[] }>('/procedures');
  }

  createProcedure(
    input: Omit<CreateProcedureInput, 'authorId'>,
    bypassOfflineForSimulation = false
  ) {
    return this.request<{ procedure: EngineeringProcedure }>(
      '/procedures',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      bypassOfflineForSimulation
    );
  }

  branchVariant(
    procedureId: string,
    input: Omit<BranchVariantInput, 'baseProcedureId' | 'approvedByLeadId'>,
    bypassOfflineForSimulation = false
  ) {
    return this.request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/branch`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      bypassOfflineForSimulation
    );
  }

  reviewProcedure(
    procedureId: string,
    decision: 'APPROVED' | 'CHANGES_REQUESTED',
    comment: string
  ) {
    return this.request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, comment }),
      }
    );
  }

  publishProcedure(procedureId: string) {
    return this.request<{ procedure: EngineeringProcedure }>(
      `/procedures/${procedureId}/publish`,
      { method: 'POST' }
    );
  }

  withdrawPartnerIp(owningOrganisation: string) {
    return this.request<{
      affectedProcedures: string[];
      withdrawnStepCount: number;
    }>('/procedures/partner-withdrawal', {
      method: 'POST',
      body: JSON.stringify({ owningOrganisation }),
    });
  }

  listEngineers() {
    return this.request<{ engineers: UserProfile[] }>('/resources/engineers');
  }

  listTools() {
    return this.request<{ tools: ToolEquipment[] }>('/resources/tools');
  }

  listAllocations() {
    return this.request<{ allocations: ResourceAllocation[] }>(
      '/resources/allocations'
    );
  }

  verifyResourceEligibility(input: {
    engineerId: string;
    toolId: string;
    projectId: string;
    assignmentStart: string;
    assignmentEnd: string;
  }) {
    return this.request<EligibilityVerificationResult>('/resources/verify', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  reserveResource(input: {
    projectId: string;
    engineerId: string;
    toolId: string;
    assignmentStart: string;
    assignmentEnd: string;
  }) {
    return this.request<{ allocation: ResourceAllocation }>(
      '/resources/reserve',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  }

  confirmAllocation(allocationId: string, leaseToken: string) {
    return this.request<{ allocation: ResourceAllocation }>(
      `/resources/allocations/${allocationId}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify({ leaseToken }),
      }
    );
  }

  releaseAllocation(allocationId: string) {
    return this.request<{ allocation: ResourceAllocation }>(
      `/resources/allocations/${allocationId}/release`,
      { method: 'POST' }
    );
  }

  downloadOfflineBundle(projectId: string) {
    return this.request<{ bundle: OfflineInspectionBundle }>(
      `/inspections/bundle/${projectId}`
    );
  }

  listInspections() {
    return this.request<{ reports: InspectionReport[] }>('/inspections');
  }

  pushSyncBatch(batch: OfflineSyncBatchPayload) {
    return this.request<{ ack: SyncAcknowledgement }>('/sync/push', {
      method: 'POST',
      body: JSON.stringify(batch),
    });
  }

  listConflicts() {
    return this.request<{ conflicts: ConflictDiscrepancyRecord[] }>(
      '/sync/conflicts'
    );
  }

  resolveConflict(
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED',
    notes: string
  ) {
    return this.request<{ conflict: ConflictDiscrepancyRecord }>(
      `/sync/conflicts/${conflictId}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ resolution, notes }),
      }
    );
  }

  getAuditLedger() {
    return this.request<{
      records: AuditRecord[];
      chainStatus: {
        valid: boolean;
        checkedCount: number;
        genesisHash: string;
        headHash: string;
      };
    }>('/audit/ledger');
  }

  getHistoricalSnapshot(reportId: string) {
    return this.request<{ snapshot: HistoricalSnapshot }>(
      `/audit/snapshot/${reportId}`
    );
  }

  getForensicDossier(projectId: string) {
    return this.request<{ dossier: ForensicDossier }>(
      `/audit/dossier/${projectId}`
    );
  }

  getPrivacyDashboard(epsilon: number) {
    return this.request<{ dashboard: DifferentialPrivacyDashboard }>(
      `/analytics/privacy-dashboard?epsilon=${epsilon}`
    );
  }

  resetPrivacyBudget() {
    return this.request<{ reset: boolean }>('/analytics/reset-budget', {
      method: 'POST',
    });
  }
}

export const apiClient = new AsterionApiClient();
