import type { CredentialsInput, IIdentityAndAccess } from '@shared/contracts';
import type {
  AuditRecord,
  AuthSession,
  ClearanceTier,
  ClientProject,
  HubLocation,
  UserProfile,
  UserRole,
} from '@shared/domain';
import { sha256Hex, signJwt, verifyJwt } from '../utils/crypto';
import { parseJsonb } from '../events/EventBus';
import type { PgDatabaseAdapter, PgQueryable } from '../db/neonPostgres';
import type { AuditLedgerComponent } from './AuditLedgerComponent';

const CLEARANCE_RANK: Record<ClearanceTier, number> = {
  TIER_1_STANDARD: 1,
  TIER_2_CONFIDENTIAL: 2,
  TIER_3_PROPRIETARY_QUARANTINE: 3,
};

/**
 * «business component» IdentityAccessComponent (Neon PostgreSQL Edition)
 * Implements IIdentityAndAccess (CW1 FR-01, BR-02 IP Quarantine & Figure 5.0)
 */
export class IdentityAccessComponent implements IIdentityAndAccess {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly auditLedger: AuditLedgerComponent
  ) {}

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

  async getUserById(
    userId: string,
    q: PgQueryable = this.db
  ): Promise<UserProfile | null> {
    const res = await q.query<Record<string, unknown>>(
      'SELECT * FROM users WHERE user_id = $1',
      [userId]
    );
    return res.rows[0] ? this.mapUserRow(res.rows[0]) : null;
  }

  async listAllPersonas(): Promise<UserProfile[]> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM users ORDER BY role ASC, full_name ASC'
    );
    return res.rows.map((r) => this.mapUserRow(r));
  }

  async authenticate(creds: CredentialsInput): Promise<AuthSession> {
    let res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
      [creds.email]
    );
    let row = res.rows[0];

    if (!row && creds.roleOverride) {
      res = await this.db.query<Record<string, unknown>>(
        'SELECT * FROM users WHERE role = $1 LIMIT 1',
        [creds.roleOverride]
      );
      row = res.rows[0];
    }

    if (!row) {
      throw new Error(
        `Authentication failed: No active corporate profile for ${creds.email}`
      );
    }

    const user = this.mapUserRow(row);
    const jwt = signJwt({
      sub: user.userId,
      role: user.role,
      hub: user.homeHub,
      clearance: user.clearanceTier,
    });

    await this.auditLedger.appendLogEntry({
      eventType: 'AUTH_SESSION_ISSUED',
      actorId: user.userId,
      actorRole: user.role,
      hub: user.homeHub,
      entityType: 'AuthSession',
      entityId: user.userId,
      summary: `Zero-trust JWT session issued for ${user.fullName} (${user.role} @ ${user.homeHub}).`,
      payloadDigest: sha256Hex(`${user.userId}|${jwt.issuedAt}`),
    });

    return {
      token: jwt.token,
      issuedAt: jwt.issuedAt,
      expiresAt: jwt.expiresAt,
      user,
    };
  }

  async verifySessionToken(token: string): Promise<UserProfile | null> {
    const decoded = verifyJwt<{ sub: string }>(token);
    if (!decoded?.sub) return null;
    return this.getUserById(decoded.sub);
  }

  async checkCurrentAuthority(
    userId: string,
    requiredRoles: UserRole[]
  ): Promise<boolean> {
    const user = await this.getUserById(userId);
    if (!user || !user.verifiedByHR) return false;
    return requiredRoles.includes(user.role);
  }

  async enforceInformationBarrier(
    userId: string,
    projectId: string,
    q: PgQueryable = this.db
  ): Promise<boolean> {
    const user = await this.getUserById(userId, q);
    if (!user) return false;

    const projRes = await q.query<{
      clearance_tier: ClearanceTier;
      operating_hub: HubLocation;
    }>(
      'SELECT clearance_tier, operating_hub FROM projects WHERE project_id = $1',
      [projectId]
    );
    const projRow = projRes.rows[0];
    if (!projRow) return false;

    const userRank = CLEARANCE_RANK[user.clearanceTier];
    const reqRank = CLEARANCE_RANK[projRow.clearance_tier];

    if (userRank < reqRank) {
      return false;
    }

    if (projRow.clearance_tier === 'TIER_3_PROPRIETARY_QUARANTINE') {
      return user.permittedProjectIds.includes(projectId);
    }

    return true;
  }

  async redactConfidentialMetadata(
    userId: string,
    project: ClientProject
  ): Promise<ClientProject> {
    const hasAccess = await this.enforceInformationBarrier(
      userId,
      project.projectId
    );
    if (hasAccess) {
      return { ...project, redacted: false };
    }

    return {
      ...project,
      clientName: `[REDACTED CLIENT — ${project.operatingHub} BR-02 QUARANTINE]`,
      confidentialNotes:
        '[REDACTED BY INFORMATION BARRIER (BR-02): Proprietary client IP isolated from unauthorized cross-hub profile]',
      redacted: true,
    };
  }

  async logPrivilegedAction(
    actorId: string,
    role: UserRole,
    actionSummary: string,
    entityId: string
  ): Promise<AuditRecord> {
    const user = await this.getUserById(actorId);
    return this.auditLedger.appendLogEntry({
      eventType: 'PRIVILEGED_BARRIER_CHECK',
      actorId,
      actorRole: role,
      hub: user?.homeHub ?? 'ABERDEEN',
      entityType: 'SecurityBarrier',
      entityId,
      summary: actionSummary,
      payloadDigest: sha256Hex(`${actorId}|${entityId}|${actionSummary}`),
    });
  }
}
