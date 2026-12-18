import React, { useEffect, useState } from 'react';
import type {
  ClientProject,
  DifferentialPrivacyDashboard,
  UserProfile,
} from '@shared/domain';
import { api } from '../lib/api';
import { Notice, type NoticeState } from '../components/Notice';

interface AnalyticsPageProps {
  currentUser: UserProfile;
  projects: ClientProject[];
}

export function AnalyticsPage({ currentUser, projects }: AnalyticsPageProps) {
  const [epsilon, setEpsilon] = useState(1.0);
  const [data, setData] = useState<DifferentialPrivacyDashboard | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const canQuery = ['DIRECTOR', 'AUDITOR', 'LEAD_SPECIALIST'].includes(
    currentUser.role
  );

  const runQuery = async (eps = epsilon) => {
    if (!canQuery) return;
    setNotice(null);
    try {
      const res = await api.getPrivacyDashboard(eps);
      setData(res.dashboard);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Query failed.',
      });
    }
  };

  useEffect(() => {
    void runQuery(1.0);
  }, [currentUser.userId]);

  const resetBudget = async () => {
    try {
      await api.resetPrivacyBudget();
      await runQuery(epsilon);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reset failed.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {!canQuery && (
        <Notice
          notice={{
            type: 'info',
            text: `Restricted for ${currentUser.role}. Switch to Director, Auditor, or Lead Specialist to run analytics.`,
          }}
        />
      )}
      <Notice notice={notice} />

      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="panel-title">Cross-hub analytics</h2>
            <p className="panel-sub">
              Aggregates hub reuse and tool wear using Laplace noise to protect client data.
            </p>
          </div>
          {data && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="badge">
                Budget remaining: {data.remainingPrivacyBudget} / 12.0 ε
              </span>
              {currentUser.role === 'DIRECTOR' && (
                <button
                  type="button"
                  onClick={() => void resetBudget()}
                  className="btn btn-sm"
                >
                  Reset budget
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end border border-slate-200 rounded p-3 bg-slate-50">
          <div className="md:col-span-2 space-y-1">
            <label htmlFor="dp-epsilon" className="label">
              Privacy parameter ε = {epsilon.toFixed(1)} (lower adds more noise)
            </label>
            <input
              id="dp-epsilon"
              type="range"
              min={0.2}
              max={3.0}
              step={0.2}
              value={epsilon}
              onChange={(e) => setEpsilon(Number(e.target.value))}
              className="w-full accent-blue-700"
            />
          </div>
          <button
            type="button"
            disabled={!canQuery}
            onClick={() => void runQuery(epsilon)}
            className="btn btn-primary"
          >
            Run query ({epsilon.toFixed(1)} ε)
          </button>
        </div>

        {data && !data.queryAllowed && (
          <Notice
            notice={{
              type: 'error',
              text: data.antiInferenceWarning ?? 'Privacy budget exhausted.',
            }}
          />
        )}

        {data && data.queryAllowed && (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Hub</th>
                  <th>Reuse score</th>
                  <th>Procedures</th>
                  <th>Variants</th>
                  <th>Noisy runs (noise)</th>
                  <th>Incentive</th>
                </tr>
              </thead>
              <tbody>
                {data.hubMetrics.map((m) => (
                  <tr key={m.hub}>
                    <td>
                      <div className="font-medium">{m.hub}</div>
                      <div className="text-xs text-slate-500">{m.hubDisplayName}</div>
                    </td>
                    <td className="mono">{m.verifiedReuseScore}%</td>
                    <td className="mono">{m.authoredProceduresCount}</td>
                    <td className="mono">{m.crossHubVariantsAdopted}</td>
                    <td className="mono text-xs">
                      {m.noisyInspectionCount} ({m.laplaceNoiseApplied >= 0 ? '+' : ''}
                      {m.laplaceNoiseApplied})
                    </td>
                    <td className="mono">£{m.budgetIncentiveGBP.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel space-y-3">
          <h3 className="panel-title">Tool wear summary</h3>
          {data?.queryAllowed ? (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Mean wear</th>
                    <th>Units</th>
                    <th>Calibrated</th>
                  </tr>
                </thead>
                <tbody>
                  {data.toolWearMetrics.map((tw) => (
                    <tr key={tw.category}>
                      <td>{tw.category}</td>
                      <td className="mono">
                        {tw.noisyMeanWearPct}%
                        <div className="w-24 h-1.5 bg-slate-200 rounded mt-1 overflow-hidden">
                          <div
                            className={`h-full ${
                              tw.noisyMeanWearPct > 75 ? 'bg-amber-600' : 'bg-blue-700'
                            }`}
                            style={{ width: `${Math.min(100, tw.noisyMeanWearPct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="mono">{tw.noisyActiveToolsCount}</td>
                      <td className="mono">{tw.calibrationCompliancePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Run a query to load tool wear metrics.</p>
          )}
        </section>

        <section className="panel space-y-3">
          <h3 className="panel-title">Project access ({currentUser.clearanceTier})</h3>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Access</th>
                  <th>Client</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.projectId}>
                    <td>
                      <div className="mono text-xs font-semibold">{p.projectCode}</div>
                      <div className="text-xs text-slate-500">{p.operatingHub}</div>
                    </td>
                    <td>
                      <span
                        className={`badge ${p.redacted ? 'badge-amber' : 'badge-green'}`}
                      >
                        {p.redacted ? 'Redacted' : 'Allowed'}
                      </span>
                    </td>
                    <td className="text-xs">
                      <div className="font-medium">{p.clientName}</div>
                      <div className="text-slate-500 mt-0.5">{p.confidentialNotes}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
