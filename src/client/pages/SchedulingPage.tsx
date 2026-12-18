import React, { useEffect, useState } from 'react';
import type {
  ClientProject,
  ConflictDiscrepancyRecord,
  ResourceAllocation,
  ToolEquipment,
  UserProfile,
} from '@shared/domain';
import type { EligibilityVerificationResult } from '@shared/contracts';
import { api } from '../lib/api';
import { Notice, type NoticeState } from '../components/Notice';

interface SchedulingPageProps {
  currentUser: UserProfile;
  projects: ClientProject[];
  onChanged: () => void;
}

export function SchedulingPage({
  currentUser,
  projects,
  onChanged,
}: SchedulingPageProps) {
  const [engineers, setEngineers] = useState<UserProfile[]>([]);
  const [tools, setTools] = useState<ToolEquipment[]>([]);
  const [allocations, setAllocations] = useState<ResourceAllocation[]>([]);
  const [conflicts, setConflicts] = useState<ConflictDiscrepancyRecord[]>([]);

  const [projectId, setProjectId] = useState('proj-northsea-14mw');
  const [engineerId, setEngineerId] = useState('usr-fe-houston');
  const [toolId, setToolId] = useState('tool-ut-02');
  const [startDate, setStartDate] = useState('2026-12-24');
  const [endDate, setEndDate] = useState('2026-12-29');

  const [check, setCheck] = useState<EligibilityVerificationResult | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const isPM = currentUser.role === 'PROJECT_MANAGER';

  const load = async () => {
    try {
      const [eRes, tRes, aRes, cRes] = await Promise.all([
        api.listEngineers(),
        api.listTools(),
        api.listAllocations(),
        api.listConflicts(),
      ]);
      setEngineers(eRes.engineers);
      setTools(tRes.tools);
      setAllocations(aRes.allocations);
      setConflicts(cRes.conflicts);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load schedule.',
      });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const verify = async () => {
      try {
        const res = await api.verifyResource({
          projectId,
          engineerId,
          toolId,
          assignmentStart: `${startDate}T06:00:00.000Z`,
          assignmentEnd: `${endDate}T18:00:00.000Z`,
        });
        setCheck(res);
      } catch {
        // Ignore when offline
      }
    };
    void verify();
  }, [projectId, engineerId, toolId, startDate, endDate, allocations]);

  const reserve = async () => {
    setNotice(null);
    try {
      const { allocation } = await api.reserveResource({
        projectId,
        engineerId,
        toolId,
        assignmentStart: `${startDate}T06:00:00.000Z`,
        assignmentEnd: `${endDate}T18:00:00.000Z`,
      });
      await load();
      onChanged();
      setNotice({
        type: 'ok',
        text: `Lease created for ${allocation.allocationId}. Click Confirm to finalize.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Booking blocked.',
      });
    }
  };

  const confirm = async (alloc: ResourceAllocation) => {
    setNotice(null);
    try {
      await api.confirmAllocation(alloc.allocationId, alloc.leaseToken);
      await load();
      onChanged();
      setNotice({ type: 'ok', text: `Confirmed ${alloc.allocationId}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Confirm failed.',
      });
    }
  };

  const release = async (id: string) => {
    setNotice(null);
    try {
      await api.releaseAllocation(id);
      await load();
      onChanged();
      setNotice({ type: 'warn', text: `Released ${id}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Release failed.',
      });
    }
  };

  const resolveConflict = async (
    conflictId: string,
    resolution: 'RESOLVED_ACCEPTED' | 'REINSPECTION_ORDERED'
  ) => {
    setNotice(null);
    try {
      await api.resolveConflict(
        conflictId,
        resolution,
        resolution === 'RESOLVED_ACCEPTED'
          ? 'Core steps satisfied; signed report accepted.'
          : 'Re-inspection requested for updated procedure steps.'
      );
      await load();
      onChanged();
      setNotice({ type: 'ok', text: `Conflict ${conflictId} marked ${resolution}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update conflict.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {!isPM && (
        <Notice
          notice={{
            type: 'info',
            text: `Read-only as ${currentUser.role}. Switch to Fiona Campbell (Project Manager) to manage bookings or conflicts.`,
          }}
        />
      )}
      <Notice notice={notice} />

      <section className="panel space-y-3">
        <h2 className="panel-title">Sync conflicts ({conflicts.length})</h2>
        {conflicts.length === 0 ? (
          <p className="text-sm text-slate-600">
            No conflicts pending. You can trigger one using &ldquo;Simulate server update&rdquo; on the Inspections tab.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Conflict</th>
                  <th>Report</th>
                  <th>Summary</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {conflicts.map((c) => (
                  <tr key={c.conflictId}>
                    <td className="mono">{c.conflictId}</td>
                    <td className="mono">{c.signedReportId}</td>
                    <td className="text-xs text-slate-700">{c.diffSummary}</td>
                    <td>
                      <span className="badge badge-amber">{c.status}</span>
                    </td>
                    <td>
                      {c.status === 'OPEN_PM_REVIEW' && isPM ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void resolveConflict(c.conflictId, 'RESOLVED_ACCEPTED')}
                            className="btn btn-primary btn-sm"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => void resolveConflict(c.conflictId, 'REINSPECTION_ORDERED')}
                            className="btn btn-danger btn-sm"
                          >
                            Re-inspect
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 panel space-y-4">
          <h2 className="panel-title">Assign engineer &amp; tool</h2>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-expired');
                setToolId('tool-ut-02');
              }}
              className="btn btn-sm"
            >
              Expired cert
            </button>
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-houston');
                setToolId('tool-expired-03');
              }}
              className="btn btn-sm"
            >
              Expired tool
            </button>
            <button
              type="button"
              onClick={() => {
                setProjectId('proj-northsea-14mw');
                setEngineerId('usr-fe-aberdeen');
                setToolId('tool-ht-01');
                setStartDate('2026-12-16');
                setEndDate('2026-12-20');
              }}
              className="btn btn-sm"
            >
              Double-booking
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="res-project" className="label">
                Project
              </label>
              <select
                id="res-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="input"
              >
                {projects.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    [{p.operatingHub}] {p.projectCode} - {p.siteName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="res-engineer" className="label">
                Engineer
              </label>
              <select
                id="res-engineer"
                value={engineerId}
                onChange={(e) => setEngineerId(e.target.value)}
                className="input"
              >
                {engineers.map((eng) => (
                  <option key={eng.userId} value={eng.userId}>
                    {eng.fullName} ({eng.homeHub}) · exp {eng.certExpiryDate.slice(0, 10)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="res-tool" className="label">
                Tool
              </label>
              <select
                id="res-tool"
                value={toolId}
                onChange={(e) => setToolId(e.target.value)}
                className="input"
              >
                {tools.map((t) => (
                  <option key={t.toolId} value={t.toolId}>
                    {t.name} · cal {t.calibrationDueDate.slice(0, 10)} ({t.wearCycles}/{t.maxSafeWearCycles})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="res-start" className="label">
                  Start
                </label>
                <input
                  id="res-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="res-end" className="label">
                  End
                </label>
                <input
                  id="res-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="input"
                />
              </div>
            </div>
          </div>

          {check && (
            <div className="border border-slate-200 rounded p-3 bg-slate-50 text-xs space-y-2">
              <div className="font-semibold text-slate-700">Eligibility check</div>
              <div className="grid grid-cols-2 gap-1.5">
                <CheckItem ok={check.engineerCertValid} label="Engineer cert" />
                <CheckItem ok={check.toolCalibrationValid} label="Tool calibration" />
                <CheckItem ok={check.clearanceValid} label="Project clearance" />
                <CheckItem ok={check.noScheduleOverlap} label="No overlap" />
              </div>
              {check.reasons.length > 0 && (
                <ul className="list-disc pl-4 text-red-700 space-y-0.5">
                  {check.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!isPM}
            onClick={() => void reserve()}
            className="btn btn-primary w-full"
          >
            Reserve lease
          </button>
        </section>

        <section className="lg:col-span-7 panel space-y-3">
          <h2 className="panel-title">Bookings ({allocations.length})</h2>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID / Project</th>
                  <th>Engineer</th>
                  <th>Tool</th>
                  <th>Dates</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map((a) => (
                  <tr key={a.allocationId}>
                    <td>
                      <div className="mono text-xs font-semibold">{a.allocationId}</div>
                      <div className="text-xs text-slate-500">{a.projectId}</div>
                    </td>
                    <td>{a.engineerName ?? a.engineerId}</td>
                    <td className="text-xs">{a.toolName ?? a.toolId}</td>
                    <td className="mono text-xs whitespace-nowrap">
                      {a.assignmentStart.slice(0, 10)}
                      <br />
                      {a.assignmentEnd.slice(0, 10)}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          a.distributedLock === 'CONFIRMED_LOCKED'
                            ? 'badge-green'
                            : a.distributedLock === 'LEASE_PENDING'
                              ? 'badge-amber'
                              : ''
                        }`}
                      >
                        {a.distributedLock}
                      </span>
                    </td>
                    <td>
                      {isPM && a.distributedLock !== 'RELEASED' ? (
                        <div className="flex flex-col gap-1.5">
                          {a.distributedLock === 'LEASE_PENDING' && (
                            <button
                              type="button"
                              onClick={() => void confirm(a)}
                              className="btn btn-primary btn-sm"
                            >
                              Confirm
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void release(a.allocationId)}
                            className="btn btn-sm"
                          >
                            Release
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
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

function CheckItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
      {ok ? 'Pass:' : 'Fail:'} {label}
    </span>
  );
}
