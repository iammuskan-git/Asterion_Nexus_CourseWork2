import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  Lock,
  Unlock,
  CheckCircle2,
  XCircle,
  AlertOctagon,
  GitFork,
} from 'lucide-react';
import type {
  ClientProject,
  ConflictDiscrepancyRecord,
  ResourceAllocation,
  ToolEquipment,
  UserProfile,
} from '@shared/domain';
import type { EligibilityVerificationResult } from '@shared/contracts';
import { apiClient } from '../edge-agent/apiClient';

interface SpecialistBookingCalendarProps {
  currentUser: UserProfile;
  projects: ClientProject[];
  daylightMode: boolean;
  onDataChanged: () => void;
}

export const SpecialistBookingCalendar: React.FC<
  SpecialistBookingCalendarProps
> = ({ currentUser, projects, daylightMode, onDataChanged }) => {
  const [engineers, setEngineers] = useState<UserProfile[]>([]);
  const [tools, setTools] = useState<ToolEquipment[]>([]);
  const [allocations, setAllocations] = useState<ResourceAllocation[]>([]);
  const [conflicts, setConflicts] = useState<ConflictDiscrepancyRecord[]>([]);

  const [projectId, setProjectId] = useState('proj-northsea-14mw');
  const [engineerId, setEngineerId] = useState('usr-fe-houston');
  const [toolId, setToolId] = useState('tool-ut-02');
  const [assignmentStart, setAssignmentStart] = useState('2026-12-24');
  const [assignmentEnd, setAssignmentEnd] = useState('2026-12-29');

  const [eligibility, setEligibility] =
    useState<EligibilityVerificationResult | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'err' | 'warn';
    msg: string;
  } | null>(null);

  const isPM = currentUser.role === 'PROJECT_MANAGER';

  const cardClass = daylightMode
    ? 'bg-white border border-slate-300 text-slate-900 shadow-sm'
    : 'bg-slate-900/90 border border-slate-800 text-slate-100';

  const inputClass = daylightMode
    ? 'bg-white border border-slate-400 text-slate-900 rounded-lg px-3 py-2 text-sm w-full'
    : 'bg-slate-950 border border-slate-700 text-slate-100 rounded-lg px-3 py-2 text-sm w-full';

  const loadData = async () => {
    try {
      const [engRes, toolRes, allocRes, confRes] = await Promise.all([
        apiClient.listEngineers(),
        apiClient.listTools(),
        apiClient.listAllocations(),
        apiClient.listConflicts(),
      ]);
      setEngineers(engRes.engineers);
      setTools(toolRes.tools);
      setAllocations(allocRes.allocations);
      setConflicts(confRes.conflicts);
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Failed to load resource schedule.',
      });
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    const check = async () => {
      try {
        const res = await apiClient.verifyResourceEligibility({
          projectId,
          engineerId,
          toolId,
          assignmentStart: `${assignmentStart}T06:00:00.000Z`,
          assignmentEnd: `${assignmentEnd}T18:00:00.000Z`,
        });
        setEligibility(res);
      } catch {
        // ignore transient offline
      }
    };
    void check();
  }, [projectId, engineerId, toolId, assignmentStart, assignmentEnd, allocations]);

  const handleAcquireTwoPhaseLock = async () => {
    setFeedback(null);
    try {
      const { allocation } = await apiClient.reserveResource({
        projectId,
        engineerId,
        toolId,
        assignmentStart: `${assignmentStart}T06:00:00.000Z`,
        assignmentEnd: `${assignmentEnd}T18:00:00.000Z`,
      });
      await loadData();
      onDataChanged();
      setFeedback({
        kind: 'ok',
        msg: `Phase 1 Distributed Lease Acquired (${allocation.allocationId}) with token ${allocation.leaseToken.slice(0, 18)}...! Click "Confirm Phase-2 Lock" below to finalize.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Booking rejected by BR-03.',
      });
    }
  };

  const handleConfirmLock = async (alloc: ResourceAllocation) => {
    setFeedback(null);
    try {
      await apiClient.confirmAllocation(alloc.allocationId, alloc.leaseToken);
      await loadData();
      onDataChanged();
      setFeedback({
        kind: 'ok',
        msg: `Phase 2 Confirmed: Allocation ${alloc.allocationId} is now CONFIRMED_LOCKED and anchored in WORM audit ledger.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Confirmation failed.',
      });
    }
  };

  const handleReleaseLock = async (allocationId: string) => {
    setFeedback(null);
    try {
      await apiClient.releaseAllocation(allocationId);
      await loadData();
      onDataChanged();
      setFeedback({
        kind: 'warn',
        msg: `Released distributed lock for ${allocationId}. Engineer & specialty tool returned to hub pool.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Release failed.',
      });
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED'
  ) => {
    setFeedback(null);
    try {
      await apiClient.resolveConflict(
        conflictId,
        resolution,
        resolution === 'RESOLVED_ACCEPTED'
          ? 'PM reviewed delta: CoreStep safety invariants satisfied; signed field evidence accepted.'
          : 'PM ordered targeted delta re-inspection for newly added procedure steps.'
      );
      await loadData();
      onDataChanged();
      setFeedback({
        kind: 'ok',
        msg: `Resolved bifurcated conflict ${conflictId} → ${resolution} (recorded in WORM ledger).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Conflict resolution failed.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {!isPM && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm">
          Viewing Resource Lock Matrix as <strong>{currentUser.role}</strong>. Switch persona to <strong>Fiona Campbell (PROJECT_MANAGER)</strong> in the top bar to acquire/confirm 2-phase locks or resolve bifurcated sync discrepancies.
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm font-medium ${
            feedback.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : feedback.kind === 'warn'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
          } ${daylightMode ? '!text-slate-900 !bg-amber-50' : ''}`}
        >
          {feedback.msg}
        </div>
      )}

      {/* Dual-Commit Conflict Discrepancy Inbox (CW1 Figure 7.0) */}
      <div className={`p-5 rounded-2xl space-y-3 ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-mono uppercase text-amber-400">
              Figure 7.0 · PM Discrepancy Notification Broker
            </span>
            <h2 className="text-lg font-bold">
              Dual-Commit Offline Sync Conflict Inbox ({conflicts.length})
            </h2>
          </div>
        </div>

        {conflicts.length === 0 ? (
          <div className="text-sm opacity-75">
            No bifurcated offline sync conflicts pending review. (Tip: Use "Simulate Server Concurrent Revision" in the Field Inspection tab while offline to trigger one!)
          </div>
        ) : (
          <div className="space-y-3">
            {conflicts.map((c) => (
              <div
                key={c.conflictId}
                className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-sm flex items-center gap-1.5 text-amber-300">
                    <GitFork className="w-4 h-4" />
                    {c.conflictId} · Signed Report: {c.signedReportId}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full font-mono bg-amber-500/20 text-amber-200">
                    {c.status}
                  </span>
                </div>
                <p className="text-sm">{c.diffSummary}</p>
                <div className="font-mono opacity-75">
                  Offline Spec Hash: {c.offlineProcedureHash.slice(0, 18)}... vs Latest Server Hash:{' '}
                  {c.latestServerProcedureHash.slice(0, 18)}...
                </div>
                {c.status === 'OPEN_PM_REVIEW' && isPM && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveConflict(
                          c.conflictId,
                          'RESOLVED_ACCEPTED'
                        )
                      }
                      className="px-4 rounded-lg font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      Accept Signed Evidence Variance
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveConflict(
                          c.conflictId,
                          'REINSPECTION_ORDERED'
                        )
                      }
                      className="px-4 rounded-lg font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                    >
                      Order Delta Re-Inspection
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Two-Phase Resource Booking Console (US-02, FR-03, BR-03) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`lg:col-span-6 p-5 rounded-2xl space-y-4 ${cardClass}`}>
          <div>
            <span className="text-xs font-mono uppercase text-sky-400">
              IResourceManager · BR-03 Certification & Calibration Lock
            </span>
            <h3 className="text-lg font-bold">
              Two-Phase Distributed Specialist & Tool Allocation
            </h3>
          </div>

          {/* 1-Tap BR-03 Invariant Test Presets */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-expired');
                setToolId('tool-ut-02');
              }}
              className="!min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/40 bg-rose-500/10 text-rose-300 cursor-pointer"
            >
              Test BR-03: Expired Engineer Cert
            </button>
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-houston');
                setToolId('tool-expired-03');
              }}
              className="!min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/40 bg-rose-500/10 text-rose-300 cursor-pointer"
            >
              Test BR-03: Expired ISO-17025 Tool
            </button>
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-aberdeen');
                setToolId('tool-ht-01');
                setAssignmentStart('2026-12-16');
                setAssignmentEnd('2026-12-20');
              }}
              className="!min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-300 cursor-pointer"
            >
              Test Double-Booking Lock Conflict
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Client Project
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className={inputClass}
              >
                {projects.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    [{p.operatingHub}] {p.projectCode} — {p.siteName} (
                    {p.clearanceTier})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Field Engineer
              </label>
              <select
                value={engineerId}
                onChange={(e) => setEngineerId(e.target.value)}
                className={inputClass}
              >
                {engineers.map((eng) => (
                  <option key={eng.userId} value={eng.userId}>
                    {eng.fullName} ({eng.homeHub}) · Cert Exp:{' '}
                    {eng.certExpiryDate.slice(0, 10)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Calibrated Specialty Tooling (ISO 17025)
              </label>
              <select
                value={toolId}
                onChange={(e) => setToolId(e.target.value)}
                className={inputClass}
              >
                {tools.map((t) => (
                  <option key={t.toolId} value={t.toolId}>
                    {t.name} · Cal Due: {t.calibrationDueDate.slice(0, 10)} · Wear:{' '}
                    {t.wearCycles}/{t.maxSafeWearCycles}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Deployment Start
                </label>
                <input
                  type="date"
                  value={assignmentStart}
                  onChange={(e) => setAssignmentStart(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Deployment End
                </label>
                <input
                  type="date"
                  value={assignmentEnd}
                  onChange={(e) => setAssignmentEnd(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Live Pre-Flight Invariant Gate Matrix */}
          {eligibility && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2 text-slate-200">
              <div className="font-mono font-semibold text-sky-400">
                Live BR-03 & Two-Phase Concurrency Pre-Flight Gate:
              </div>
              <div className="grid grid-cols-2 gap-2">
                <GateBadge
                  ok={eligibility.engineerCertValid}
                  label="Engineer Cert Valid"
                />
                <GateBadge
                  ok={eligibility.toolCalibrationValid}
                  label="ISO 17025 Tool Calibrated"
                />
                <GateBadge
                  ok={eligibility.clearanceValid}
                  label="BR-02 Security Clearance"
                />
                <GateBadge
                  ok={eligibility.noScheduleOverlap}
                  label="No Double-Booking Overlap"
                />
              </div>
              {eligibility.reasons.length > 0 && (
                <div className="pt-1 text-rose-400 space-y-1">
                  {eligibility.reasons.map((r, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertOctagon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{r}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!isPM}
            onClick={handleAcquireTwoPhaseLock}
            className="w-full inline-flex items-center justify-center gap-2 px-5 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-500 text-white cursor-pointer disabled:opacity-40"
          >
            <Lock className="w-4 h-4" />
            Phase 1: Acquire Distributed Resource Lease Lock
          </button>
        </div>

        {/* Active Allocations & Lease Confirmation Table */}
        <div className={`lg:col-span-6 p-5 rounded-2xl space-y-3 ${cardClass}`}>
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-sky-400" />
            <h3 className="text-lg font-bold">
              Active Distributed Locks & Allocations ({allocations.length})
            </h3>
          </div>

          <div className="space-y-3">
            {allocations.map((a) => (
              <div
                key={a.allocationId}
                className="p-3.5 rounded-xl border border-slate-700/70 bg-slate-950/30 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-sm">
                    {a.allocationId} · {a.projectId}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-mono ${
                      a.distributedLock === 'CONFIRMED_LOCKED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : a.distributedLock === 'LEASE_PENDING'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {a.distributedLock}
                  </span>
                </div>
                <div className="opacity-85">
                  <div>
                    <strong>Engineer:</strong> {a.engineerName ?? a.engineerId}
                  </div>
                  <div>
                    <strong>Specialty Tool:</strong> {a.toolName ?? a.toolId}
                  </div>
                  <div className="font-mono mt-0.5">
                    Window: {a.assignmentStart.slice(0, 10)} →{' '}
                    {a.assignmentEnd.slice(0, 10)}
                  </div>
                </div>

                {isPM && a.distributedLock !== 'RELEASED' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {a.distributedLock === 'LEASE_PENDING' && (
                      <button
                        type="button"
                        onClick={() => void handleConfirmLock(a)}
                        className="!min-h-10 px-3.5 rounded-lg font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                      >
                        Phase 2: Confirm Distributed Lock
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleReleaseLock(a.allocationId)}
                      className="!min-h-10 inline-flex items-center gap-1.5 px-3.5 rounded-lg font-semibold border border-slate-600 hover:bg-slate-800 cursor-pointer"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Release Lock
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const GateBadge: React.FC<{ ok: boolean; label: string }> = ({ ok, label }) => (
  <div
    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
      ok
        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
        : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
    }`}
  >
    {ok ? (
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
    ) : (
      <XCircle className="w-3.5 h-3.5 shrink-0" />
    )}
    <span>{label}</span>
  </div>
);
