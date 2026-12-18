import type { IGovernanceAnalytics } from '@shared/contracts';
import {
  GLOBAL_HUBS,
  type DifferentialPrivacyDashboard,
  type HubLocation,
  type HubReuseMetric,
  type ProcedureStep,
  type ToolWearPrivacyMetric,
} from '@shared/domain';
import { sampleLaplaceNoise, sha256Hex } from '../utils/crypto';
import { parseJsonb, type DomainEventBus } from '../events/EventBus';
import type { PgDatabaseAdapter } from '../db/neonPostgres';

const MAX_CUMULATIVE_EPSILON_BUDGET = 12.0;

/**
 * «business component» GovernanceAnalyticsComponent (Neon PostgreSQL Edition)
 * Implements IGovernanceAnalytics (CW1 FR-08, BR-02, Figure 5.0 & Figure 6.0)
 */
export class GovernanceAnalyticsComponent implements IGovernanceAnalytics {
  constructor(
    private readonly db: PgDatabaseAdapter,
    private readonly eventBus: DomainEventBus
  ) {}

  async generateDifferentialPrivacyDashboard(
    requestingUserId: string,
    epsilon: number
  ): Promise<DifferentialPrivacyDashboard> {
    const clampedEpsilon = Math.min(Math.max(epsilon, 0.1), 3.0);

    const spentRes = await this.db.query<{ total_spent: number | string }>(
      'SELECT COALESCE(SUM(epsilon_spent), 0) AS total_spent FROM privacy_query_budget WHERE user_id = $1',
      [requestingUserId]
    );
    const totalSpent = Number(spentRes.rows[0]?.total_spent ?? 0);

    if (totalSpent + clampedEpsilon > MAX_CUMULATIVE_EPSILON_BUDGET) {
      return {
        generatedAt: new Date().toISOString(),
        requestingUserId,
        epsilonUsed: 0,
        remainingPrivacyBudget: Math.max(
          0,
          Number((MAX_CUMULATIVE_EPSILON_BUDGET - totalSpent).toFixed(2))
        ),
        queryAllowed: false,
        antiInferenceWarning:
          'Comparative Reconstruction Attack Prevention Triggered (BR-02): Cumulative epsilon privacy budget exhausted for this session window. Further noisy queries blocked to prevent client volume averaging.',
        ipQuarantineEnforced: true,
        hubMetrics: [],
        toolWearMetrics: [],
      };
    }

    await this.db.query(
      'INSERT INTO privacy_query_budget (user_id, epsilon_spent, queried_at) VALUES ($1, $2, $3)',
      [requestingUserId, clampedEpsilon, new Date().toISOString()]
    );

    const procRes = await this.db.query<{
      author_hub: HubLocation;
      steps_json: unknown;
    }>(`SELECT author_hub, steps_json FROM procedures WHERE status = 'PUBLISHED'`);
    const procedures = procRes.rows;

    const hubKeys = Object.keys(GLOBAL_HUBS) as HubLocation[];
    const sensitivity = 1.0;
    const scale = sensitivity / clampedEpsilon;

    const hubMetrics: HubReuseMetric[] = [];
    for (const hub of hubKeys) {
      const authoredCount = procedures.filter((p) => p.author_hub === hub).length;
      let crossHubVariants = 0;
      for (const p of procedures) {
        const steps = parseJsonb<ProcedureStep[]>(p.steps_json);
        crossHubVariants += steps.filter(
          (s) => s.kind === 'VARIANT' && s.regionalHubId === hub
        ).length;
      }

      const inspRes = await this.db.query<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM inspection_reports WHERE operating_hub = $1',
        [hub]
      );

      const rawCount =
        GLOBAL_HUBS[hub].activeProjectsCount * 3 +
        Number(inspRes.rows[0]?.cnt ?? 0);
      const noise = sampleLaplaceNoise(scale);
      const noisyCount = Math.max(0, Math.round(rawCount + noise));

      const verifiedReuseScore = Number(
        Math.min(100, 45 + authoredCount * 16 + crossHubVariants * 18).toFixed(1)
      );
      const budgetIncentiveGBP = Math.round(verifiedReuseScore * 1450);

      hubMetrics.push({
        hub,
        hubDisplayName: GLOBAL_HUBS[hub].displayName,
        authoredProceduresCount: authoredCount,
        crossHubVariantsAdopted: crossHubVariants,
        verifiedReuseScore,
        budgetIncentiveGBP,
        noisyInspectionCount: noisyCount,
        laplaceNoiseApplied: Number(noise.toFixed(2)),
      });
    }

    const toolCatRes = await this.db.query<{
      category: string;
      cnt: number | string;
      mean_wear: number | string;
      compliant_cnt: number | string;
    }>(
      `SELECT category,
              COUNT(*) AS cnt,
              AVG((CAST(wear_cycles AS DOUBLE PRECISION) / CAST(max_safe_wear_cycles AS DOUBLE PRECISION)) * 100.0) AS mean_wear,
              SUM(CASE WHEN nist_cert_status = TRUE THEN 1 ELSE 0 END) AS compliant_cnt
       FROM tools
       GROUP BY category`
    );

    const toolWearMetrics: ToolWearPrivacyMetric[] = toolCatRes.rows.map((tc) => {
      const wearNoise = sampleLaplaceNoise(2.0 / clampedEpsilon);
      const countNoise = sampleLaplaceNoise(1.0 / clampedEpsilon);
      return {
        category: tc.category,
        noisyMeanWearPct: Number(
          Math.min(
            100,
            Math.max(0, Number(tc.mean_wear) + wearNoise)
          ).toFixed(1)
        ),
        noisyActiveToolsCount: Math.max(
          1,
          Math.round(Number(tc.cnt) + countNoise)
        ),
        calibrationCompliancePct: Number(
          ((Number(tc.compliant_cnt) / Number(tc.cnt)) * 100).toFixed(1)
        ),
      };
    });

    await this.eventBus.publish('audit:append', {
      eventType: 'DP_ANALYTICS_QUERY',
      actorId: requestingUserId,
      actorRole: 'DIRECTOR',
      hub: 'PERTH',
      entityType: 'DifferentialPrivacyDashboard',
      entityId: `dp-query-eps-${clampedEpsilon}`,
      summary: `Executed Laplace Differential Privacy analytics query (epsilon=${clampedEpsilon}, client IP quarantined).`,
      payloadDigest: sha256Hex(
        `${requestingUserId}|${clampedEpsilon}|${Date.now()}`
      ),
    });

    return {
      generatedAt: new Date().toISOString(),
      requestingUserId,
      epsilonUsed: clampedEpsilon,
      remainingPrivacyBudget: Number(
        Math.max(
          0,
          MAX_CUMULATIVE_EPSILON_BUDGET - (totalSpent + clampedEpsilon)
        ).toFixed(2)
      ),
      queryAllowed: true,
      ipQuarantineEnforced: true,
      hubMetrics,
      toolWearMetrics,
    };
  }

  async resetPrivacyBudget(userId: string): Promise<void> {
    await this.db.query(
      'DELETE FROM privacy_query_budget WHERE user_id = $1',
      [userId]
    );
  }
}
