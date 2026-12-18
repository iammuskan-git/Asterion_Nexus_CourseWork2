import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import {
  GLOBAL_HUBS,
  type HubLocation,
  type UserProfile,
  type UserRole,
} from '@shared/domain';
import type { AsterionComponentContainer } from '../container';

interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

export function createApiGatewayRouter(
  container: AsterionComponentContainer
): Router {
  const router = Router();
  const {
    identityAccess,
    procedureRegistry,
    specialistAllocation,
    fieldInspection,
    syncConflictResolver,
    auditLedger,
    governanceAnalytics,
  } = container;

  // Zero-Trust JWT Authentication Middleware (CW1 Section 8.2 API Gateway Routing)
  const requireAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader?.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'ZERO_TRUST_AUTH_REQUIRED',
          message: 'Valid Bearer JWT token required by Asterion API Gateway.',
        });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const user = await identityAccess.verifySessionToken(token);
      if (!user) {
        res.status(401).json({
          error: 'INVALID_OR_EXPIRED_JWT',
          message: 'Session token failed signature or expiration check.',
        });
        return;
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireRoles =
    (...roles: UserRole[]) =>
    async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        if (!req.user) {
          res.status(401).json({ error: 'UNAUTHENTICATED' });
          return;
        }
        const authorized = await identityAccess.checkCurrentAuthority(
          req.user.userId,
          roles
        );
        if (!authorized) {
          await identityAccess.logPrivilegedAction(
            req.user.userId,
            req.user.role,
            `RBAC denied access to ${req.method} ${req.path} (required: ${roles.join(',')})`,
            req.path
          );
          res.status(403).json({
            error: 'RBAC_AUTHORITY_DENIED',
            message: `Role ${req.user.role} is not authorized. Required: ${roles.join(' or ')}.`,
          });
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    };

  // --- Health & Demographics (NFR-02 & Table 1) ---
  router.get('/health', async (_req, res) => {
    const [chain, pgVer] = await Promise.all([
      auditLedger.verifyEntireChain(),
      container.db.query<{ version: string; current_database: string }>(
        'SELECT version() AS version, current_database() AS current_database'
      ),
    ]);
    res.json({
      status: 'OPERATIONAL',
      service: 'Asterion Nexus CBSE Enterprise Server (Neon PostgreSQL)',
      databaseEngine: 'Neon Serverless PostgreSQL (WORM PL/pgSQL Triggers)',
      postgresDatabase: pgVer.rows[0]?.current_database ?? 'neondb',
      neonBranch: container.db.metadata?.branchName ?? process.env.NEON_BRANCH ?? 'local-pg',
      neonBranchId: container.db.metadata?.branchId ?? process.env.NEON_BRANCH_ID ?? null,
      pooledConnection: container.db.metadata?.pooled ?? false,
      uptimeTarget: '99.95%',
      wormChainValid: chain.valid,
      ledgerBlockCount: chain.checkedCount,
      hubs: Object.values(GLOBAL_HUBS),
      serverTimeUTC: new Date().toISOString(),
    });
  });

  // --- Identity & Access (FR-01) ---
  router.get('/auth/personas', async (_req, res) => {
    const personas = await identityAccess.listAllPersonas();
    res.json({ personas });
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const { email, roleOverride } = req.body as {
        email: string;
        roleOverride?: UserRole;
      };
      const session = await identityAccess.authenticate({
        email,
        roleOverride,
      });
      res.json(session);
    } catch (err) {
      res.status(401).json({
        error: 'AUTH_FAILED',
        message: err instanceof Error ? err.message : 'Authentication failed',
      });
    }
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // --- Projects with BR-02 IP Quarantine Metadata Redaction ---
  router.get(
    '/projects',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const projects = await fieldInspection.listProjects(req.user!.userId);
      res.json({ projects });
    }
  );

  // --- Procedure Authoring & Catalog (FR-02 & BR-01) ---
  router.get('/procedures', requireAuth, async (req, res) => {
    const includeDrafts = req.query.includeDrafts !== 'false';
    const procedures = await procedureRegistry.listProcedures(includeDrafts);
    res.json({ procedures });
  });

  router.post(
    '/procedures',
    requireAuth,
    requireRoles('LEAD_SPECIALIST'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const created = await procedureRegistry.submitProposal({
          ...req.body,
          authorId: req.user!.userId,
        });
        res.status(201).json({ procedure: created });
      } catch (err) {
        res.status(400).json({
          error: 'BR01_PROCEDURE_VALIDATION_FAILED',
          message:
            err instanceof Error
              ? err.message
              : 'Invalid procedure specification',
        });
      }
    }
  );

  router.post(
    '/procedures/:id/branch',
    requireAuth,
    requireRoles('LEAD_SPECIALIST'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const branched = await procedureRegistry.branchRegionalVariant({
          baseProcedureId: String(req.params.id),
          newVersionTag: req.body.newVersionTag,
          regionalHubId: req.body.regionalHubId,
          approvedByLeadId: req.user!.userId,
          addedVariantSteps: req.body.addedVariantSteps,
        });
        res.status(201).json({ procedure: branched });
      } catch (err) {
        res.status(400).json({
          error: 'VARIANT_BRANCH_FAILED',
          message: err instanceof Error ? err.message : 'Branching failed',
        });
      }
    }
  );

  router.post(
    '/procedures/:id/review',
    requireAuth,
    requireRoles('LEAD_SPECIALIST'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const updated = await procedureRegistry.submitPeerReview(
          String(req.params.id),
          {
            reviewerId: req.user!.userId,
            reviewerName: req.user!.fullName,
            hub: req.user!.homeHub,
            decision: req.body.decision,
            comment: req.body.comment,
          }
        );
        res.json({ procedure: updated });
      } catch (err) {
        res.status(400).json({
          error: 'PEER_REVIEW_FAILED',
          message: err instanceof Error ? err.message : 'Peer review failed',
        });
      }
    }
  );

  router.post(
    '/procedures/:id/publish',
    requireAuth,
    requireRoles('LEAD_SPECIALIST'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const published = await procedureRegistry.publishApprovedProcedure(
          String(req.params.id),
          req.user!.userId
        );
        res.json({ procedure: published });
      } catch (err) {
        res.status(400).json({
          error: 'PUBLISH_GATE_BLOCKED',
          message: err instanceof Error ? err.message : 'Publish failed',
        });
      }
    }
  );

  router.post(
    '/procedures/partner-withdrawal',
    requireAuth,
    requireRoles('LEAD_SPECIALIST', 'DIRECTOR'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await procedureRegistry.flagPartnerWithdrawal(
          req.body.owningOrganisation,
          req.user!.userId
        );
        res.json(result);
      } catch (err) {
        res.status(400).json({
          error: 'WITHDRAWAL_FAILED',
          message: err instanceof Error ? err.message : 'Withdrawal failed',
        });
      }
    }
  );

  // --- Resource Scheduling & 2-Phase Distributed Locking (FR-03 & BR-03) ---
  router.get('/resources/engineers', requireAuth, async (req, res) => {
    const hub = req.query.hub as HubLocation | undefined;
    const engineers = await specialistAllocation.listEngineers(hub);
    res.json({ engineers });
  });

  router.get('/resources/tools', requireAuth, async (req, res) => {
    const hub = req.query.hub as HubLocation | undefined;
    const tools = await specialistAllocation.listTools(hub);
    res.json({ tools });
  });

  router.get('/resources/allocations', requireAuth, async (req, res) => {
    const projectId = req.query.projectId as string | undefined;
    const allocations = await specialistAllocation.listAllocations(projectId);
    res.json({ allocations });
  });

  router.post('/resources/verify', requireAuth, async (req, res) => {
    const { engineerId, toolId, projectId, assignmentStart, assignmentEnd } =
      req.body;
    const verification = await specialistAllocation.verifyCertification(
      engineerId,
      toolId,
      projectId,
      assignmentStart,
      assignmentEnd
    );
    res.json(verification);
  });

  router.post(
    '/resources/reserve',
    requireAuth,
    requireRoles('PROJECT_MANAGER'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const allocation = await specialistAllocation.reserveResource({
          ...req.body,
          requestedBy: req.user!.userId,
        });
        res.status(201).json({ allocation });
      } catch (err) {
        res.status(409).json({
          error: 'BR03_RESOURCE_LOCK_REJECTED',
          message:
            err instanceof Error ? err.message : 'Resource booking blocked',
        });
      }
    }
  );

  router.post(
    '/resources/allocations/:id/confirm',
    requireAuth,
    requireRoles('PROJECT_MANAGER'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const confirmed = await specialistAllocation.confirmReservation(
          String(req.params.id),
          req.body.leaseToken,
          req.user!.userId
        );
        res.json({ allocation: confirmed });
      } catch (err) {
        res.status(400).json({
          error: 'LEASE_CONFIRMATION_FAILED',
          message: err instanceof Error ? err.message : 'Confirmation failed',
        });
      }
    }
  );

  router.post(
    '/resources/allocations/:id/release',
    requireAuth,
    requireRoles('PROJECT_MANAGER'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const released = await specialistAllocation.releaseLock(
          String(req.params.id),
          req.user!.userId
        );
        res.json({ allocation: released });
      } catch (err) {
        res.status(400).json({
          error: 'RELEASE_FAILED',
          message: err instanceof Error ? err.message : 'Release failed',
        });
      }
    }
  );

  // --- Offline Inspection Bundle & Reports (FR-04 & FR-06 & BR-04) ---
  router.get('/inspections', requireAuth, async (req, res) => {
    const projectId = req.query.projectId as string | undefined;
    const reports = await fieldInspection.listInspectionReports(projectId);
    res.json({ reports });
  });

  router.get(
    '/inspections/bundle/:projectId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const bundle = await fieldInspection.packageOfflineInspectionBundle(
          String(req.params.projectId),
          req.user!.userId
        );
        res.json({ bundle });
      } catch (err) {
        res.status(403).json({
          error: 'OFFLINE_BUNDLE_DENIED',
          message: err instanceof Error ? err.message : 'Cannot package bundle',
        });
      }
    }
  );

  // --- Offline Sync & Dual-Commit Conflict Bifurcation (FR-05 & BR-05 & Figure 7.0) ---
  router.post('/sync/push', requireAuth, async (req, res) => {
    try {
      const ack = await syncConflictResolver.pushOfflineBatch(req.body);
      res.json({ ack });
    } catch (err) {
      res.status(400).json({
        error: 'SYNC_BATCH_REJECTED',
        message: err instanceof Error ? err.message : 'Sync batch rejected',
      });
    }
  });

  router.get('/sync/delta', requireAuth, async (req, res) => {
    const since = req.query.since as string | undefined;
    const delta = await syncConflictResolver.getDelta(since);
    res.json(delta);
  });

  router.get('/sync/conflicts', requireAuth, async (_req, res) => {
    const conflicts = await syncConflictResolver.listConflictDiscrepancies();
    res.json({ conflicts });
  });

  router.post(
    '/sync/conflicts/:id/resolve',
    requireAuth,
    requireRoles('PROJECT_MANAGER'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const resolved = await syncConflictResolver.resolveConflictDiscrepancy(
          String(req.params.id),
          req.body.resolution,
          req.body.notes,
          req.user!.userId
        );
        res.json({ conflict: resolved });
      } catch (err) {
        res.status(400).json({
          error: 'CONFLICT_RESOLUTION_FAILED',
          message: err instanceof Error ? err.message : 'Resolution failed',
        });
      }
    }
  );

  // --- WORM Audit Ledger & Forensic Dossier (FR-07 & BR-06) ---
  router.get('/audit/ledger', requireAuth, async (req, res) => {
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const entityId = req.query.entityId as string | undefined;
    const [records, chainStatus] = await Promise.all([
      auditLedger.listAuditRecords(limit, entityId),
      auditLedger.verifyEntireChain(),
    ]);
    res.json({ records, chainStatus });
  });

  router.get('/audit/verify-chain', requireAuth, async (_req, res) => {
    res.json(await auditLedger.verifyEntireChain());
  });

  router.get('/audit/verify/:txUuid', requireAuth, async (req, res) => {
    res.json(await auditLedger.verifyProof(String(req.params.txUuid)));
  });

  router.get('/audit/snapshot/:reportId', requireAuth, async (req, res) => {
    try {
      const snapshot = await auditLedger.reconstructHistoricalSnapshot(
        String(req.params.reportId)
      );
      res.json({ snapshot });
    } catch (err) {
      res.status(404).json({
        error: 'SNAPSHOT_NOT_FOUND',
        message: err instanceof Error ? err.message : 'Snapshot failed',
      });
    }
  });

  router.get(
    '/audit/dossier/:projectId',
    requireAuth,
    requireRoles('AUDITOR', 'DIRECTOR', 'PROJECT_MANAGER'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const dossier = await auditLedger.generateDossier(
          String(req.params.projectId),
          req.user!.userId
        );
        res.json({ dossier });
      } catch (err) {
        res.status(404).json({
          error: 'DOSSIER_GENERATION_FAILED',
          message: err instanceof Error ? err.message : 'Dossier failed',
        });
      }
    }
  );

  // --- Differential Privacy Cross-Hub Analytics (FR-08 & BR-02) ---
  router.get(
    '/analytics/privacy-dashboard',
    requireAuth,
    requireRoles('DIRECTOR', 'AUDITOR', 'LEAD_SPECIALIST'),
    async (req: AuthenticatedRequest, res) => {
      const epsilon = req.query.epsilon ? Number(req.query.epsilon) : 1.0;
      const dashboard =
        await governanceAnalytics.generateDifferentialPrivacyDashboard(
          req.user!.userId,
          epsilon
        );
      res.json({ dashboard });
    }
  );

  router.post(
    '/analytics/reset-budget',
    requireAuth,
    requireRoles('DIRECTOR'),
    async (req: AuthenticatedRequest, res) => {
      await governanceAnalytics.resetPrivacyBudget(req.user!.userId);
      res.json({ reset: true });
    }
  );

  return router;
}
