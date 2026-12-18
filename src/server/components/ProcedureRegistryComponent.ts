import type {
  BranchVariantInput,
  CreateProcedureInput,
  IProcedureCatalog,
} from '@shared/contracts';
import type {
  CoreStep,
  EngineeringProcedure,
  HubLocation,
  ProcedureReview,
  ProcedureState,
  ProcedureStep,
  VariantStep,
} from '@shared/domain';
import { computeCanonicalHash, newUUID } from '../utils/crypto';
import { parseJsonb, type DomainEventBus } from '../events/EventBus';
import type { PgDatabaseAdapter } from '../db/neonPostgres';

/**
 * «business component» ProcedureRegistryComponent (Neon PostgreSQL JSONB Edition)
 * Implements IProcedureCatalog (CW1 Table 8 Part B.1, Figure 4.0, Figure 5.0 & BR-01)
 */
export class ProcedureRegistryComponent implements IProcedureCatalog {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly eventBus: DomainEventBus
  ) {}

  private mapRow(row: Record<string, unknown>): EngineeringProcedure {
    return {
      procedureId: String(row.procedure_id),
      title: String(row.title),
      globalVersion: String(row.global_version),
      status: row.status as ProcedureState,
      sha256Checksum: String(row.sha256_checksum),
      equipmentSpec: String(row.equipment_spec),
      authorId: String(row.author_id),
      authorHub: row.author_hub as HubLocation,
      parentProcedureId: row.parent_procedure_id
        ? String(row.parent_procedure_id)
        : null,
      effectiveTimestamp: String(row.effective_timestamp),
      steps: parseJsonb(row.steps_json),
      reviews: parseJsonb(row.reviews_json),
    };
  }

  async getPublishedProcedure(
    procedureId: string,
    version?: string
  ): Promise<EngineeringProcedure | null> {
    const res = version
      ? await this.db.query<Record<string, unknown>>(
          `SELECT * FROM procedures WHERE procedure_id = $1 AND global_version = $2 AND status = 'PUBLISHED'`,
          [procedureId, version]
        )
      : await this.db.query<Record<string, unknown>>(
          `SELECT * FROM procedures WHERE procedure_id = $1 AND status = 'PUBLISHED'`,
          [procedureId]
        );

    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  async getProcedureById(
    procedureId: string
  ): Promise<EngineeringProcedure | null> {
    const res = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM procedures WHERE procedure_id = $1',
      [procedureId]
    );
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  async listProcedures(includeDrafts = true): Promise<EngineeringProcedure[]> {
    const res = includeDrafts
      ? await this.db.query<Record<string, unknown>>(
          'SELECT * FROM procedures ORDER BY effective_timestamp DESC'
        )
      : await this.db.query<Record<string, unknown>>(
          `SELECT * FROM procedures WHERE status = 'PUBLISHED' ORDER BY effective_timestamp DESC`
        );
    return res.rows.map((r) => this.mapRow(r));
  }

  validateRules(
    steps: ProcedureStep[],
    parentSteps?: ProcedureStep[]
  ): { valid: boolean; violations: string[] } {
    const violations: string[] = [];

    if (steps.length === 0) {
      violations.push('Procedure must define at least one step.');
    }

    const coreSteps = steps.filter((s): s is CoreStep => s.kind === 'CORE');
    if (coreSteps.length === 0) {
      violations.push(
        'Safety Governance Violation: Procedure must include at least one locked CoreStep safety invariant.'
      );
    }

    for (const cs of coreSteps) {
      if (cs.immutableLock !== true) {
        violations.push(
          `CoreStep "${cs.title}" (${cs.invariantRuleId}) must enforce immutableLock = true.`
        );
      }
      if (cs.mandatoryTolerance <= 0) {
        violations.push(
          `CoreStep "${cs.title}" (${cs.invariantRuleId}) must specify a positive mandatoryTolerance.`
        );
      }
    }

    if (parentSteps) {
      const parentCores = parentSteps.filter(
        (s): s is CoreStep => s.kind === 'CORE'
      );
      for (const pCore of parentCores) {
        const matching = coreSteps.find(
          (c) => c.invariantRuleId === pCore.invariantRuleId
        );
        if (!matching) {
          violations.push(
            `CoreStep Lock Violation: Cannot remove parent safety invariant ${pCore.invariantRuleId} ("${pCore.title}").`
          );
        } else {
          if (matching.targetValue !== pCore.targetValue) {
            violations.push(
              `CoreStep Lock Violation: Cannot alter target value of locked safety invariant ${pCore.invariantRuleId} (expected ${pCore.targetValue} ${pCore.expectedUnit}).`
            );
          }
          if (matching.mandatoryTolerance > pCore.mandatoryTolerance) {
            violations.push(
              `CoreStep Lock Violation: Cannot loosen mandatory tolerance of ${pCore.invariantRuleId} beyond ±${pCore.mandatoryTolerance} ${pCore.expectedUnit}.`
            );
          }
        }
      }
    }

    return { valid: violations.length === 0, violations };
  }

  async submitProposal(
    input: CreateProcedureInput
  ): Promise<EngineeringProcedure> {
    const hydratedSteps: ProcedureStep[] = input.steps.map((s, idx) => {
      if (s.kind === 'CORE') {
        return {
          ...s,
          stepId: `step-${newUUID().slice(0, 8)}`,
          stepNumber: idx + 1,
          immutableLock: true,
        };
      }
      return {
        ...s,
        stepId: `step-${newUUID().slice(0, 8)}`,
        variantId: `var-${newUUID().slice(0, 8)}`,
        stepNumber: idx + 1,
        isWithdrawn: false,
      };
    });

    const parent = input.parentProcedureId
      ? await this.getProcedureById(input.parentProcedureId)
      : null;

    const validation = this.validateRules(hydratedSteps, parent?.steps);
    if (!validation.valid) {
      throw new Error(validation.violations.join(' | '));
    }

    const procedureId = `proc-${newUUID()}`;
    const sha256Checksum = computeCanonicalHash({
      title: input.title,
      globalVersion: input.globalVersion,
      steps: hydratedSteps,
    });
    const status: ProcedureState = input.publishImmediately
      ? 'PUBLISHED'
      : 'IN_REVIEW';
    const effectiveTimestamp = new Date().toISOString();

    const procedure: EngineeringProcedure = {
      procedureId,
      title: input.title,
      globalVersion: input.globalVersion,
      status,
      sha256Checksum,
      equipmentSpec: input.equipmentSpec,
      authorId: input.authorId,
      authorHub: input.authorHub,
      parentProcedureId: input.parentProcedureId ?? null,
      effectiveTimestamp,
      steps: hydratedSteps,
      reviews: [],
    };

    await this.db.query(
      `INSERT INTO procedures (
        procedure_id, title, global_version, status, sha256_checksum,
        equipment_spec, author_id, author_hub, parent_procedure_id,
        effective_timestamp, steps_json, reviews_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb)`,
      [
        procedure.procedureId,
        procedure.title,
        procedure.globalVersion,
        procedure.status,
        procedure.sha256Checksum,
        procedure.equipmentSpec,
        procedure.authorId,
        procedure.authorHub,
        procedure.parentProcedureId,
        procedure.effectiveTimestamp,
        JSON.stringify(procedure.steps),
        JSON.stringify(procedure.reviews),
      ]
    );

    if (status === 'PUBLISHED') {
      await this.autoUpdateAssignedProjectsIfSuperseded(
        procedure.parentProcedureId,
        procedure.procedureId
      );
      await this.eventBus.publish('audit:append', {
        eventType: 'PROCEDURE_PUBLISHED',
        actorId: input.authorId,
        actorRole: 'LEAD_SPECIALIST',
        hub: input.authorHub,
        entityType: 'EngineeringProcedure',
        entityId: procedure.procedureId,
        summary: `Published immutable procedure "${procedure.title}" (${procedure.globalVersion}) [SHA-256: ${procedure.sha256Checksum.slice(0, 12)}...].`,
        payloadDigest: procedure.sha256Checksum,
      });
    }

    return procedure;
  }

  async branchRegionalVariant(
    input: BranchVariantInput
  ): Promise<EngineeringProcedure> {
    const base = await this.getProcedureById(input.baseProcedureId);
    if (!base) {
      throw new Error(`Base procedure ${input.baseProcedureId} not found.`);
    }

    const appendedVariants: VariantStep[] = input.addedVariantSteps.map(
      (v, idx) => ({
        ...v,
        stepId: `step-${newUUID().slice(0, 8)}`,
        variantId: `var-${newUUID().slice(0, 8)}`,
        stepNumber: base.steps.length + idx + 1,
        isWithdrawn: false,
      })
    );

    const combinedSteps: ProcedureStep[] = [...base.steps, ...appendedVariants];
    const validation = this.validateRules(combinedSteps, base.steps);
    if (!validation.valid) {
      throw new Error(validation.violations.join(' | '));
    }

    const procedureId = `proc-${newUUID()}`;
    const sha256Checksum = computeCanonicalHash({
      title: `${base.title} [${input.regionalHubId} Variant]`,
      globalVersion: input.newVersionTag,
      steps: combinedSteps,
    });
    const effectiveTimestamp = new Date().toISOString();

    const branched: EngineeringProcedure = {
      procedureId,
      title: `${base.title} [${input.regionalHubId} Variant]`,
      globalVersion: input.newVersionTag,
      status: 'PUBLISHED',
      sha256Checksum,
      equipmentSpec: base.equipmentSpec,
      authorId: input.approvedByLeadId,
      authorHub: input.regionalHubId,
      parentProcedureId: base.procedureId,
      effectiveTimestamp,
      steps: combinedSteps,
      reviews: [
        {
          reviewerId: input.approvedByLeadId,
          reviewerName: 'Regional Lead Specialist',
          hub: input.regionalHubId,
          decision: 'APPROVED',
          comment: `Regional variant branched for ${input.regionalHubId} preserving all CoreStep safety locks.`,
          timestamp: effectiveTimestamp,
        },
      ],
    };

    await this.db.query(
      `INSERT INTO procedures (
        procedure_id, title, global_version, status, sha256_checksum,
        equipment_spec, author_id, author_hub, parent_procedure_id,
        effective_timestamp, steps_json, reviews_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb)`,
      [
        branched.procedureId,
        branched.title,
        branched.globalVersion,
        branched.status,
        branched.sha256Checksum,
        branched.equipmentSpec,
        branched.authorId,
        branched.authorHub,
        branched.parentProcedureId,
        branched.effectiveTimestamp,
        JSON.stringify(branched.steps),
        JSON.stringify(branched.reviews),
      ]
    );

    await this.autoUpdateAssignedProjectsIfSuperseded(
      base.procedureId,
      branched.procedureId,
      input.regionalHubId
    );

    await this.eventBus.publish('audit:append', {
      eventType: 'PROCEDURE_VARIANT_BRANCHED',
      actorId: input.approvedByLeadId,
      actorRole: 'LEAD_SPECIALIST',
      hub: input.regionalHubId,
      entityType: 'EngineeringProcedure',
      entityId: branched.procedureId,
      summary: `Branched ${input.regionalHubId} variant (${branched.globalVersion}) from ${base.procedureId} with new UUID & SHA-256.`,
      payloadDigest: branched.sha256Checksum,
    });

    return branched;
  }

  async submitPeerReview(
    procedureId: string,
    review: Omit<ProcedureReview, 'timestamp'>
  ): Promise<EngineeringProcedure> {
    const proc = await this.getProcedureById(procedureId);
    if (!proc) throw new Error(`Procedure ${procedureId} not found.`);
    if (proc.status === 'PUBLISHED') {
      throw new Error(
        'BR-01 Immutability: Published procedures are sealed; create a new version proposal for peer review.'
      );
    }

    const updatedReviews: ProcedureReview[] = [
      ...proc.reviews,
      { ...review, timestamp: new Date().toISOString() },
    ];

    await this.db.query(
      'UPDATE procedures SET reviews_json = $1::jsonb WHERE procedure_id = $2',
      [JSON.stringify(updatedReviews), procedureId]
    );

    return { ...proc, reviews: updatedReviews };
  }

  async publishApprovedProcedure(
    procedureId: string,
    publisherId: string
  ): Promise<EngineeringProcedure> {
    const proc = await this.getProcedureById(procedureId);
    if (!proc) throw new Error(`Procedure ${procedureId} not found.`);
    if (proc.status === 'PUBLISHED') return proc;

    const hasApproval = proc.reviews.some((r) => r.decision === 'APPROVED');
    if (!hasApproval) {
      throw new Error(
        'Governance Gate: At least one APPROVED peer review is required before publishing.'
      );
    }

    const now = new Date().toISOString();
    await this.db.query(
      `UPDATE procedures SET status = 'PUBLISHED', effective_timestamp = $1 WHERE procedure_id = $2`,
      [now, procedureId]
    );

    await this.autoUpdateAssignedProjectsIfSuperseded(
      proc.parentProcedureId,
      proc.procedureId
    );

    await this.eventBus.publish('audit:append', {
      eventType: 'PROCEDURE_PUBLISHED',
      actorId: publisherId,
      actorRole: 'LEAD_SPECIALIST',
      hub: proc.authorHub,
      entityType: 'EngineeringProcedure',
      entityId: proc.procedureId,
      summary: `Peer-reviewed procedure "${proc.title}" (${proc.globalVersion}) published to Neon PostgreSQL WORM catalog.`,
      payloadDigest: proc.sha256Checksum,
    });

    return { ...proc, status: 'PUBLISHED', effectiveTimestamp: now };
  }

  async flagPartnerWithdrawal(
    owningOrganisation: string,
    actorId: string
  ): Promise<{ affectedProcedures: string[]; withdrawnStepCount: number }> {
    const published = await this.listProcedures(false);
    const affectedProcedures: string[] = [];
    let withdrawnStepCount = 0;

    for (const proc of published) {
      const matchingVariants = proc.steps.filter(
        (s): s is VariantStep =>
          s.kind === 'VARIANT' &&
          s.owningOrganisation.toLowerCase() ===
            owningOrganisation.toLowerCase() &&
          !s.isWithdrawn
      );

      if (matchingVariants.length === 0) continue;

      withdrawnStepCount += matchingVariants.length;
      affectedProcedures.push(proc.procedureId);

      await this.db.query(
        `UPDATE procedures SET status = 'WITHDRAWN_LEGAL_HOLD' WHERE procedure_id = $1`,
        [proc.procedureId]
      );

      const cleanSteps = proc.steps
        .filter(
          (s) =>
            !(
              s.kind === 'VARIANT' &&
              s.owningOrganisation.toLowerCase() ===
                owningOrganisation.toLowerCase()
            )
        )
        .map((s, i) => ({ ...s, stepNumber: i + 1 }));

      const replacementVersion = `${proc.globalVersion}-IP-CLEAN`;
      const replacementId = `proc-${newUUID()}`;
      const replacementHash = computeCanonicalHash({
        title: proc.title,
        globalVersion: replacementVersion,
        steps: cleanSteps,
      });

      await this.db.query(
        `INSERT INTO procedures (
          procedure_id, title, global_version, status, sha256_checksum,
          equipment_spec, author_id, author_hub, parent_procedure_id,
          effective_timestamp, steps_json, reviews_json
        ) VALUES ($1,$2,$3,'PUBLISHED',$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)`,
        [
          replacementId,
          proc.title,
          replacementVersion,
          replacementHash,
          proc.equipmentSpec,
          actorId,
          proc.authorHub,
          proc.procedureId,
          new Date().toISOString(),
          JSON.stringify(cleanSteps),
          JSON.stringify(proc.reviews),
        ]
      );

      await this.autoUpdateAssignedProjectsIfSuperseded(
        proc.procedureId,
        replacementId
      );

      await this.eventBus.publish('audit:append', {
        eventType: 'PARTNER_IP_WITHDRAWAL',
        actorId,
        actorRole: 'LEAD_SPECIALIST',
        hub: proc.authorHub,
        entityType: 'EngineeringProcedure',
        entityId: replacementId,
        summary: `Partner IP withdrawal for "${owningOrganisation}": quarantined ${proc.procedureId} and minted clean successor ${replacementId}.`,
        payloadDigest: replacementHash,
      });
    }

    return { affectedProcedures, withdrawnStepCount };
  }

  private async autoUpdateAssignedProjectsIfSuperseded(
    oldProcedureId: string | null,
    newProcedureId: string,
    hubFilter?: HubLocation
  ): Promise<void> {
    if (!oldProcedureId) return;
    if (hubFilter) {
      await this.db.query(
        'UPDATE projects SET assigned_procedure_id = $1 WHERE assigned_procedure_id = $2 AND operating_hub = $3',
        [newProcedureId, oldProcedureId, hubFilter]
      );
    } else {
      await this.db.query(
        'UPDATE projects SET assigned_procedure_id = $1 WHERE assigned_procedure_id = $2',
        [newProcedureId, oldProcedureId]
      );
    }
  }
}
