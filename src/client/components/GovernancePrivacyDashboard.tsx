import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Shield,
  Sliders,
  RefreshCcw,
  Lock,
  Globe2,
  Wrench,
} from 'lucide-react';
import type {
  ClientProject,
  DifferentialPrivacyDashboard,
  UserProfile,
} from '@shared/domain';
import { apiClient } from '../edge-agent/apiClient';

interface GovernancePrivacyDashboardProps {
  currentUser: UserProfile;
  projects: ClientProject[];
  daylightMode: boolean;
}

export const GovernancePrivacyDashboard: React.FC<
  GovernancePrivacyDashboardProps
> = ({ currentUser, projects, daylightMode }) => {
  const [epsilon, setEpsilon] = useState<number>(1.0);
  const [dashboard, setDashboard] =
    useState<DifferentialPrivacyDashboard | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const canQueryAnalytics = [
    'DIRECTOR',
    'AUDITOR',
    'LEAD_SPECIALIST',
  ].includes(currentUser.role);

  const cardClass = daylightMode
    ? 'bg-white border border-slate-300 text-slate-900 shadow-sm'
    : 'bg-slate-900/90 border border-slate-800 text-slate-100';

  const runDpQuery = async (targetEps = epsilon) => {
    if (!canQueryAnalytics) return;
    setErrMsg(null);
    try {
      const res = await apiClient.getPrivacyDashboard(targetEps);
      setDashboard(res.dashboard);
    } catch (err) {
      setErrMsg(
        err instanceof Error
          ? err.message
          : 'Differential privacy query denied.'
      );
    }
  };

  useEffect(() => {
    void runDpQuery(1.0);
  }, [currentUser.userId]);

  const handleResetBudget = async () => {
    try {
      await apiClient.resetPrivacyBudget();
      await runDpQuery(epsilon);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  return (
    <div className="space-y-6">
      {!canQueryAnalytics && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm">
          Cross-Hub Differential Privacy Analytics requires <strong>DIRECTOR</strong>, <strong>AUDITOR</strong>, or <strong>LEAD_SPECIALIST</strong> authority. Switch persona to <strong>Marcus Sterling-Hayes (DIRECTOR)</strong> in the top bar.
        </div>
      )}

      {errMsg && (
        <div className="p-4 rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300 text-sm">
          {errMsg}
        </div>
      )}

      {/* Laplace Differential Privacy Controller (US-06, FR-08, BR-02) */}
      <div className={`p-5 rounded-2xl space-y-4 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-mono uppercase text-sky-400">
              IGovernanceAnalytics · FR-08 & BR-02 Laplace Noise Engine
            </span>
            <h2 className="text-lg font-bold mt-0.5">
              Cross-Hub Knowledge Reuse & Differential Privacy Telemetry
            </h2>
          </div>

          {dashboard && (
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                Remaining Session ε Budget: {dashboard.remainingPrivacyBudget} / 12.0
              </span>
              {currentUser.role === 'DIRECTOR' && (
                <button
                  type="button"
                  onClick={handleResetBudget}
                  className="!min-h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCcw className="w-3.5 h-3.5" />
                  Reset Demo ε Budget
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-100">
          <div className="md:col-span-2 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="flex items-center gap-1.5 text-sky-300 font-bold">
                <Sliders className="w-4 h-4" />
                Privacy Parameter ε (Epsilon) = {epsilon.toFixed(1)}
              </span>
              <span className="opacity-75">
                Scale b = Δf/ε = {(1 / epsilon).toFixed(2)} (Lower ε = Stronger Privacy Noise)
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={3.0}
              step={0.2}
              value={epsilon}
              onChange={(e) => setEpsilon(Number(e.target.value))}
              className="w-full accent-sky-500 cursor-pointer"
            />
          </div>

          <button
            type="button"
            disabled={!canQueryAnalytics}
            onClick={() => void runDpQuery(epsilon)}
            className="inline-flex items-center justify-center gap-2 px-5 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-500 text-white cursor-pointer disabled:opacity-40"
          >
            <BarChart3 className="w-4 h-4" />
            Execute Noisy DP Query (Spend {epsilon.toFixed(1)} ε)
          </button>
        </div>

        {dashboard && !dashboard.queryAllowed && (
          <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-sm font-medium">
            {dashboard.antiInferenceWarning}
          </div>
        )}

        {dashboard && dashboard.queryAllowed && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {dashboard.hubMetrics.map((m) => (
              <div
                key={m.hub}
                className="p-4 rounded-xl border border-slate-700/70 bg-slate-950/40 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-sky-400">
                    {m.hub}
                  </span>
                  <Globe2 className="w-4 h-4 opacity-50" />
                </div>
                <div className="text-2xl font-extrabold">
                  {m.verifiedReuseScore}%
                </div>
                <div className="text-xs opacity-75">Verified Reuse Score</div>

                <div className="pt-2 border-t border-slate-800 text-xs font-mono space-y-1">
                  <div>Specs Authored: {m.authoredProceduresCount}</div>
                  <div>Variants Adopted: {m.crossHubVariantsAdopted}</div>
                  <div className="text-emerald-400">
                    Incentive: £{m.budgetIncentiveGBP.toLocaleString()}
                  </div>
                  <div className="text-amber-300">
                    DP Noisy Runs: {m.noisyInspectionCount} (Lap:{' '}
                    {m.laplaceNoiseApplied >= 0 ? '+' : ''}
                    {m.laplaceNoiseApplied})
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tool Wear DP Metrics & BR-02 IP Quarantine Live Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl space-y-3 ${cardClass}`}>
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-sky-400" />
            <h3 className="text-base font-bold">
              Differential-Privacy Aggregated Tool Wear & ISO 17025 Compliance
            </h3>
          </div>

          {dashboard?.toolWearMetrics.map((tw) => (
            <div
              key={tw.category}
              className="p-3.5 rounded-xl border border-slate-700/70 bg-slate-950/30 space-y-1.5 text-xs"
            >
              <div className="flex justify-between font-bold text-sm">
                <span>{tw.category}</span>
                <span className="font-mono text-sky-400">
                  ~{tw.noisyMeanWearPct}% Noisy Mean Wear
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    tw.noisyMeanWearPct > 75 ? 'bg-amber-500' : 'bg-sky-500'
                  }`}
                  style={{ width: `${Math.min(100, tw.noisyMeanWearPct)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono opacity-75">
                <span>DP Active Pool: ~{tw.noisyActiveToolsCount} units</span>
                <span>ISO 17025 Compliant: {tw.calibrationCompliancePct}%</span>
              </div>
            </div>
          ))}
        </div>

        <div className={`p-5 rounded-2xl space-y-3 ${cardClass}`}>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold">
              BR-02 Client IP Quarantine & Information Barrier Live View
            </h3>
          </div>
          <p className="text-xs opacity-75">
            Shows how <code>IdentityAccessComponent.redactConfidentialMetadata()</code> dynamically isolates proprietary client identities & notes based on your active persona ({currentUser.fullName} — {currentUser.clearanceTier}):
          </p>

          <div className="space-y-2.5">
            {projects.map((p) => (
              <div
                key={p.projectId}
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  p.redacted
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-emerald-500/30 bg-emerald-500/5'
                }`}
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-bold">
                    [{p.operatingHub}] {p.projectCode}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    {p.redacted ? 'QUARANTINED (REDACTED)' : 'CLEARED'}
                  </span>
                </div>
                <div className="font-semibold">{p.clientName}</div>
                <div className="opacity-80">{p.confidentialNotes}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
