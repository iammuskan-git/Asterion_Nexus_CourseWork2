import type {
  EligibilityVerificationResult,
  IResourceManager,
  ReserveResourceInput,
} from '@shared/contracts';
import type {
  ClearanceTier,
  HubLocation,
  LockEnum,
  ResourceAllocation,
  ToolEquipment,
  UserProfile,
  UserRole,
} from '@shared/domain';
import { newUUID, sha256Hex } from '../utils/crypto';
import { parseJsonb, type DomainEventBus } from '../events/EventBus';
import type { PgDatabaseAdapter, PgQueryable } from '../db/neonPostgres';
import type { IdentityAccessComponent } from './IdentityAccessComponent';

/**
 * «business component» SpecialistAllocationComponent (Neon PostgreSQL Row-Lock Edition)
 * Implements IResourceManager (CW1 Table 8 Part B.2, Figure 4.0, Figure 5.0 & BR-03)
 */
export class SpecialistAllocationComponent implements IResourceManager {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly identityAccess: IdentityAccessComponent,
    private readonly eventBus: DomainEventBus
  ) {}

  private mapToolRow(row: Record<string, unknown>): ToolEquipment {
    return {
      toolId: String(row.tool_id),
      name: String(row.name),
      serialNumber: String(row.serial_number),
      category: String(row.category),
      homeHub: row.home_hub as HubLocation,
      calibrationDueDate: String(row.calibration_due_date),
      torqueAccuracy: String(row.torque_accuracy),
      nistCertStatus: Boolean(row.nist_cert_status),
      wearCycles: Number(row.wear_cycles),
      maxSafeWearCycles: Number(row.max_safe_wear_cycles),
    };
  }

  private mapUserRow(row: Record<string, unknown>): UserProfile {
    return {
      userId: String(row.user_id),
      legacyRefId: String(row.legacy_ref_id),
      fullName: String(row.full_name),
      email: String(row.email),
      role: row.role as UserRole,
      homeHub: row.home_hub as HubLocation,
      competencyTier: String(row.competency_tier),
      certName: String(row.cert_name),
      certValidFrom: String(row.cert_valid_from),
      certExpiryDate: String(row.cert_expiry_date),
      verifiedByHR: Boolean(row.verified_by_hr),
      clearanceTier: row.clearance_tier as ClearanceTier,
      permittedProjectIds: parseJsonb<string[]>(row.permitted_projects_json),
    };
  }

  private mapAllocationRow(row: Record<string, unknown>): ResourceAllocation {
    return {
      allocationId: String(row.allocation_id),
      projectId: String(row.project_id),
      engineerId: String(row.engineer_id),
      engineerName: row.engineer_name ? String(row.engineer_name) : undefined,
      toolId: String(row.tool_id),
      toolName: row.tool_name ? String(row.tool_name) : undefined,
      assignmentStart: String(row.assignment_start),
      assignmentEnd: String(row.assignment_end),
      distributedLock: row.distributed_lock as LockEnum,
      leaseToken: String(row.lease_token),
      leaseExpiresAt: String(row.lease_expires_at),
      clientApproved: Boolean(row.client_approved),
      createdBy: String(row.created_by),
      createdAt: String(row.created_at),
    };
  }

  async listEngineers(hub?: HubLocation): Promise<UserProfile[]> {
    const res = hub
      ? await this.db.query<Record<string, unknown>>(
          `SELECT * FROM users WHERE role = 'FIELD_ENGINEER' AND home_hub = $1 ORDER BY full_name ASC`,
          [hub]
        )
      : await this.db.query<Record<string, unknown>>(
          `SELECT * FROM users WHERE role = 'FIELD_ENGINEER' ORDER BY full_name ASC`
        );
    return res.rows.map((r) => this.mapUserRow(r));
  }

  async listTools(hub?: HubLocation): Promise<ToolEquipment[]> {
    const res = hub
      ? await this.db.query<Record<string, unknown>>(
          'SELECT * FROM tools WHERE home_hub = $1 ORDER BY name ASC',
          [hub]
        )
      : await this.db.query<Record<string, unknown>>(
          'SELECT * FROM tools ORDER BY name ASC'
        );
    return res.rows.map((r) => this.mapToolRow(r));
  }

  async listAllocations(projectId?: string): Promise<ResourceAllocation[]> {
    const baseSql = `
      SELECT a.*, u.full_name AS engineer_name, t.name AS tool_name
      FROM resource_allocations a
      LEFT JOIN users u ON u.user_id = a.engineer_id
      LEFT JOIN tools t ON t.tool_id = a.tool_id
    `;
    const res = projectId
      ? await this.db.query<Record<string, unknown>>(
          `${baseSql} WHERE a.project_id = $1 ORDER BY a.created_at DESC`,
          [projectId]
        )
      : await this.db.query<Record<string, unknown>>(
          `${baseSql} ORDER BY a.created_at DESC`
        );
    return res.rows.map((r) => this.mapAllocationRow(r));
  }

  private async verifyWithQueryable(
    q: PgQueryable,
    engineerId: string,
    toolId: string,
    projectId: string,
    assignmentStart: string,
    assignmentEnd: string
  ): Promise<EligibilityVerificationResult> {
    const reasons: string[] = [];
    const startMs = new Date(assignmentStart).getTime();
    const endMs = new Date(assignmentEnd).getTime();

    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      return {
        eligible: false,
        engineerCertValid: false,
        toolCalibrationValid: false,
        clearanceValid: false,
        noScheduleOverlap: false,
        reasons: ['Assignment end date must be after assignment start date.'],
      };
    }

    const engRes = await q.query<Record<string, unknown>>(
      'SELECT * FROM users WHERE user_id = $1',
      [engineerId]
    );
    const toolRes = await q.query<Record<string, unknown>>(
      'SELECT * FROM tools WHERE tool_id = $1',
      [toolId]
    );

    const engRow = engRes.rows[0];
    const toolRow = toolRes.rows[0];

    if (!engRow) reasons.push(`Engineer ${engineerId} not found.`);
    if (!toolRow) reasons.push(`Tool ${toolId} not found.`);

    let engineerCertValid = false;
    if (engRow) {
      const eng = this.mapUserRow(engRow);
      const certExpMs = new Date(eng.certExpiryDate).getTime();
      if (!eng.verifiedByHR) {
        reasons.push(
          `BR-03 Violation: Engineer ${eng.fullName} lacks HR verification.`
        );
      } else if (certExpMs < endMs) {
        reasons.push(
          `BR-03 Certification Lock: ${eng.fullName}'s certification (${eng.certName}) expires on ${eng.certExpiryDate.slice(0, 10)}, prior to assignment completion (${assignmentEnd.slice(0, 10)}).`
        );
      } else {
        engineerCertValid = true;
      }
    }

    let toolCalibrationValid = false;
    if (toolRow) {
      const tool = this.mapToolRow(toolRow);
      const calExpMs = new Date(tool.calibrationDueDate).getTime();
      if (!tool.nistCertStatus) {
        reasons.push(
          `BR-03 Calibration Lock: Tool "${tool.name}" lacks active ISO 17025 / NIST calibration status.`
        );
      } else if (calExpMs < endMs) {
        reasons.push(
          `BR-03 Calibration Lock: Tool "${tool.name}" ISO 17025 calibration expires on ${tool.calibrationDueDate.slice(0, 10)}, prior to assignment end.`
        );
      } else if (tool.wearCycles >= tool.maxSafeWearCycles) {
        reasons.push(
          `BR-03 Tool Wear Lock: Tool "${tool.name}" reached maximum safe wear cycles (${tool.wearCycles}/${tool.maxSafeWearCycles}).`
        );
      } else {
        toolCalibrationValid = true;
      }
    }

    const clearanceValid = await this.identityAccess.enforceInformationBarrier(
      engineerId,
      projectId,
      q
    );
    if (!clearanceValid) {
      reasons.push(
        `BR-02 Information Barrier: Engineer is not cleared for project ${projectId}'s proprietary security tier.`
      );
    }

    const overlapRes = await q.query<Record<string, unknown>>(
      `SELECT allocation_id, engineer_id, tool_id, assignment_start, assignment_end
       FROM resource_allocations
       WHERE distributed_lock IN ('LEASE_PENDING', 'CONFIRMED_LOCKED')
         AND (engineer_id = $1 OR tool_id = $2)
         AND assignment_start < $3
         AND assignment_end > $4`,
      [engineerId, toolId, assignmentEnd, assignmentStart]
    );

    const noScheduleOverlap = overlapRes.rows.length === 0;
    if (!noScheduleOverlap) {
      for (const ov of overlapRes.rows) {
        if (String(ov.engineer_id) === engineerId) {
          reasons.push(
            `Two-Phase Concurrency Lock Conflict: Engineer is already booked on allocation ${ov.allocation_id} (${String(ov.assignment_start).slice(0, 10)} to ${String(ov.assignment_end).slice(0, 10)}).`
          );
        }
        if (String(ov.tool_id) === toolId) {
          reasons.push(
            `Two-Phase Concurrency Lock Conflict: Specialty tool is already locked on allocation ${ov.allocation_id} (${String(ov.assignment_start).slice(0, 10)} to ${String(ov.assignment_end).slice(0, 10)}).`
          );
        }
      }
    }

    return {
      eligible:
        engineerCertValid &&
        toolCalibrationValid &&
        clearanceValid &&
        noScheduleOverlap,
      engineerCertValid,
      toolCalibrationValid,
      clearanceValid,
      noScheduleOverlap,
      reasons,
    };
  }

  async verifyCertification(
    engineerId: string,
    toolId: string,
    projectId: string,
    assignmentStart: string,
    assignmentEnd: string
  ): Promise<EligibilityVerificationResult> {
    return this.verifyWithQueryable(
      this.db,
      engineerId,
      toolId,
      projectId,
      assignmentStart,
      assignmentEnd
    );
  }

  /**
   * Phase 1 of Two-Phase Concurrency Lock:
   * Uses PostgreSQL row-level SELECT ... FOR UPDATE locking on engineer & tool rows
   * to prevent race-condition double-booking across concurrent cloud requests.
   */
  async reserveResource(
    input: ReserveResourceInput
  ): Promise<ResourceAllocation> {
    const { allocationId, leaseToken } = await this.db.withTransaction(
      async (tx) => {
        await tx.query(
          'SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE',
          [input.engineerId]
        );
        await tx.query(
          'SELECT tool_id FROM tools WHERE tool_id = $1 FOR UPDATE',
          [input.toolId]
        );

        const check = await this.verifyWithQueryable(
          tx,
          input.engineerId,
          input.toolId,
          input.projectId,
          input.assignmentStart,
          input.assignmentEnd
        );

        if (!check.eligible) {
          throw new Error(check.reasons.join(' | '));
        }

        const newId = `alloc-${newUUID().slice(0, 12)}`;
        const token = `lease-${newUUID()}`;
        const createdAt = new Date().toISOString();
        const leaseExpiresAt = new Date(
          Date.now() + 30 * 60 * 1000
        ).toISOString();

        await tx.query(
          `INSERT INTO resource_allocations (
            allocation_id, project_id, engineer_id, tool_id,
            assignment_start, assignment_end, distributed_lock,
            lease_token, lease_expires_at, client_approved, created_by, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,'LEASE_PENDING',$7,$8,TRUE,$9,$10)`,
          [
            newId,
            input.projectId,
            input.engineerId,
            input.toolId,
            input.assignmentStart,
            input.assignmentEnd,
            token,
            leaseExpiresAt,
            input.requestedBy,
            createdAt,
          ]
        );

        return { allocationId: newId, leaseToken: token };
      }
    );

    await this.eventBus.publish('audit:append', {
      eventType: 'RESOURCE_LEASE_LOCKED',
      actorId: input.requestedBy,
      actorRole: 'PROJECT_MANAGER',
      hub: 'ABERDEEN',
      entityType: 'ResourceAllocation',
      entityId: allocationId,
      summary: `2-Phase Lease Lock acquired (${allocationId}) for engineer ${input.engineerId} & tool ${input.toolId} on ${input.projectId}.`,
      payloadDigest: sha256Hex(`${allocationId}|${leaseToken}`),
    });

    const all = await this.listAllocations();
    return all.find((a) => a.allocationId === allocationId)!;
  }

  async confirmReservation(
    allocationId: string,
    leaseToken: string,
    actorId: string
  ): Promise<ResourceAllocation> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM resource_allocations WHERE allocation_id = $1',
      [allocationId]
    );
    const row = res.rows[0];

    if (!row) {
      throw new Error(`Allocation ${allocationId} not found.`);
    }
    if (String(row.lease_token) !== leaseToken) {
      throw new Error(
        'Invalid distributed lease token for two-phase lock confirmation.'
      );
    }
    if (String(row.distributed_lock) === 'RELEASED') {
      throw new Error(`Allocation ${allocationId} was already released.`);
    }

    await this.db.query(
      `UPDATE resource_allocations SET distributed_lock = 'CONFIRMED_LOCKED' WHERE allocation_id = $1`,
      [allocationId]
    );

    await this.eventBus.publish('audit:append', {
      eventType: 'RESOURCE_RESERVATION_CONFIRMED',
      actorId,
      actorRole: 'PROJECT_MANAGER',
      hub: 'ABERDEEN',
      entityType: 'ResourceAllocation',
      entityId: allocationId,
      summary: `Confirmed distributed lock for resource allocation ${allocationId}.`,
      payloadDigest: sha256Hex(`${allocationId}|CONFIRMED_LOCKED`),
    });

    const all = await this.listAllocations();
    return all.find((a) => a.allocationId === allocationId)!;
  }

  async releaseLock(
    allocationId: string,
    actorId: string
  ): Promise<ResourceAllocation> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM resource_allocations WHERE allocation_id = $1',
      [allocationId]
    );
    if (!res.rows[0]) {
      throw new Error(`Allocation ${allocationId} not found.`);
    }

    await this.db.query(
      `UPDATE resource_allocations SET distributed_lock = 'RELEASED' WHERE allocation_id = $1`,
      [allocationId]
    );

    await this.eventBus.publish('audit:append', {
      eventType: 'RESOURCE_LOCK_RELEASED',
      actorId,
      actorRole: 'PROJECT_MANAGER',
      hub: 'ABERDEEN',
      entityType: 'ResourceAllocation',
      entityId: allocationId,
      summary: `Released distributed resource lock ${allocationId}.`,
      payloadDigest: sha256Hex(`${allocationId}|RELEASED`),
    });

    const all = await this.listAllocations();
    return all.find((a) => a.allocationId === allocationId)!;
  }
}
