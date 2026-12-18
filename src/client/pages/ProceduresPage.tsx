import React, { useEffect, useState } from 'react';
import {
  GLOBAL_HUBS,
  type EngineeringProcedure,
  type HubLocation,
  type UserProfile,
} from '@shared/domain';
import { api } from '../lib/api';
import { Notice, type NoticeState } from '../components/Notice';

interface ProceduresPageProps {
  currentUser: UserProfile;
  onChanged: () => void;
}

export function ProceduresPage({ currentUser, onChanged }: ProceduresPageProps) {
  const [procedures, setProcedures] = useState<EngineeringProcedure[]>([]);
  const [selectedId, setSelectedId] = useState('proc-14mw-v2-houston');

  const [branchHub, setBranchHub] = useState<HubLocation>('STAVANGER');
  const [branchVersion, setBranchVersion] = useState('v2.5.0-NORTHSEA-ARCTIC');
  const [variantTitle, setVariantTitle] = useState(
    'Sub-Zero Nacelle De-Icing Pre-Heat Check'
  );
  const [variantTarget, setVariantTarget] = useState(15);
  const [variantTolerance, setVariantTolerance] = useState(3);
  const [variantUnit, setVariantUnit] = useState('°C');

  const [proposalTitle, setProposalTitle] = useState(
    '16 MW Floating Wind Mooring & Torque Protocol'
  );
  const [proposalVersion, setProposalVersion] = useState('v1.0.0-RC1');
  const [coreTarget, setCoreTarget] = useState(2150);
  const [coreTolerance, setCoreTolerance] = useState(20);

  const [notice, setNotice] = useState<NoticeState | null>(null);
  const canEdit = currentUser.role === 'LEAD_SPECIALIST';

  const load = async () => {
    try {
      const { procedures: list } = await api.listProcedures();
      setProcedures(list);
      if (list.length > 0 && !list.some((p) => p.procedureId === selectedId)) {
        setSelectedId(list[0].procedureId);
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load procedures.',
      });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const selected =
    procedures.find((p) => p.procedureId === selectedId) ?? procedures[0];

  const branchVariant = async () => {
    if (!selected) return;
    setNotice(null);
    try {
      const { procedure } = await api.branchVariant(selected.procedureId, {
        newVersionTag: branchVersion,
        regionalHubId: branchHub,
        addedVariantSteps: [
          {
            stepNumber: selected.steps.length + 1,
            kind: 'VARIANT',
            title: variantTitle,
            instruction: `Regional ${branchHub} addition. Parent core steps stay locked.`,
            safetyCritical: false,
            expectedUnit: variantUnit,
            siteCondition: `${branchHub} site conditions`,
            regionalHubId: branchHub,
            approvedByLead: currentUser.userId,
            operatingConditionTags: [branchHub],
            owningOrganisation: `Asterion ${branchHub} Hub`,
            ipLicenseClause: 'INTERNAL-CROSS-HUB-SHAREABLE',
            targetValue: variantTarget,
            mandatoryTolerance: variantTolerance,
          },
        ],
      });
      await load();
      setSelectedId(procedure.procedureId);
      onChanged();
      setNotice({
        type: 'ok',
        text: `Created ${procedure.globalVersion} (${procedure.procedureId}).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Branching failed.',
      });
    }
  };

  const testUnsafeEdit = async () => {
    const base = procedures.find((p) => p.procedureId === 'proc-14mw-v2-houston');
    if (!base) return;
    setNotice(null);
    try {
      await api.createProcedure({
        title: 'Weakened Houston 14 MW Torque Tolerance Test',
        globalVersion: 'v2.4.1-UNSAFE',
        equipmentSpec: base.equipmentSpec,
        authorHub: currentUser.homeHub,
        parentProcedureId: base.procedureId,
        steps: [
          {
            stepNumber: 1,
            kind: 'CORE',
            title: 'Weakened M64 Torque Step',
            instruction: 'Loosen tolerance from ±25 Nm to ±120 Nm.',
            safetyCritical: true,
            expectedUnit: 'Nm',
            invariantRuleId: 'INV-HOU-14MW-TORQUE-01',
            immutableLock: true,
            targetValue: 1850,
            mandatoryTolerance: 120,
          },
        ],
      });
    } catch (err) {
      setNotice({
        type: 'warn',
        text: `Blocked as expected: ${err instanceof Error ? err.message : 'Rejected'}`,
      });
    }
  };

  const submitProposal = async () => {
    setNotice(null);
    try {
      const { procedure } = await api.createProcedure({
        title: proposalTitle,
        globalVersion: proposalVersion,
        equipmentSpec: '16 MW Offshore Turbine',
        authorHub: currentUser.homeHub,
        publishImmediately: false,
        steps: [
          {
            stepNumber: 1,
            kind: 'CORE',
            title: 'M72 Primary Flange Tension Check',
            instruction: 'Verify calibrated bolt load stays within tolerance.',
            safetyCritical: true,
            expectedUnit: 'Nm',
            invariantRuleId: `INV-16MW-${Date.now().toString().slice(-4)}`,
            immutableLock: true,
            targetValue: coreTarget,
            mandatoryTolerance: coreTolerance,
          },
        ],
      });
      await load();
      setSelectedId(procedure.procedureId);
      setNotice({
        type: 'ok',
        text: `Submitted ${procedure.globalVersion} for peer review.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Proposal failed.',
      });
    }
  };

  const approveAndPublish = async (id: string) => {
    setNotice(null);
    try {
      await api.reviewProcedure(id, 'APPROVED', 'Core tolerances reviewed and approved.');
      const { procedure } = await api.publishProcedure(id);
      await load();
      onChanged();
      setNotice({ type: 'ok', text: `Published ${procedure.globalVersion}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Publish failed.',
      });
    }
  };

  const withdrawPartner = async () => {
    setNotice(null);
    try {
      const res = await api.withdrawPartnerIp('Nordic Subsea Partner Consortium');
      await load();
      onChanged();
      setNotice({
        type: 'warn',
        text: `Withdrew ${res.withdrawnStepCount} partner step(s) across ${res.affectedProcedures.length} procedure(s) and published clean replacements.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Withdrawal failed.',
      });
    }
  };

  const statusBadge = (status: EngineeringProcedure['status']) =>
    status === 'PUBLISHED'
      ? 'badge-green'
      : status === 'IN_REVIEW'
        ? 'badge-amber'
        : 'badge-red';

  return (
    <div className="space-y-5">
      {!canEdit && (
        <Notice
          notice={{
            type: 'info',
            text: `Read-only as ${currentUser.role}. Switch to Dr. Elena Vance (Lead Specialist) to edit or publish procedures.`,
          }}
        />
      )}
      <Notice notice={notice} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 panel space-y-3">
          <h2 className="panel-title">Procedures ({procedures.length})</h2>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded">
            {procedures.map((proc) => (
              <button
                key={proc.procedureId}
                type="button"
                onClick={() => setSelectedId(proc.procedureId)}
                className={`w-full text-left p-3 block cursor-pointer ${
                  selected?.procedureId === proc.procedureId
                    ? 'bg-blue-50'
                    : 'bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-xs font-semibold text-blue-800">
                    {proc.globalVersion}
                  </span>
                  <span className={`badge ${statusBadge(proc.status)}`}>
                    {proc.status}
                  </span>
                </div>
                <div className="font-medium text-slate-900 mt-1">{proc.title}</div>
                <div className="text-xs text-slate-500 mono mt-0.5 truncate">
                  {proc.authorHub} · {proc.sha256Checksum.slice(0, 16)}...
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 panel space-y-4">
          {selected && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="panel-title">{selected.title}</h2>
                  <p className="panel-sub mono text-xs break-all">
                    {selected.procedureId} · SHA-256: {selected.sha256Checksum}
                  </p>
                  {selected.parentProcedureId && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Parent: <span className="mono">{selected.parentProcedureId}</span>
                    </p>
                  )}
                </div>

                {selected.status === 'IN_REVIEW' && canEdit && (
                  <button
                    type="button"
                    onClick={() => void approveAndPublish(selected.procedureId)}
                    className="btn btn-primary btn-sm"
                  >
                    Approve &amp; publish
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Step</th>
                      <th>Type</th>
                      <th>Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.steps.map((s) => (
                      <tr key={s.stepId}>
                        <td className="mono">{s.stepNumber}</td>
                        <td>
                          <div className="font-medium">{s.title}</div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {s.instruction}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              s.kind === 'CORE' ? 'badge-amber' : 'badge-blue'
                            }`}
                          >
                            {s.kind === 'CORE' ? 'Core (locked)' : `Variant (${s.regionalHubId})`}
                          </span>
                        </td>
                        <td className="mono text-xs whitespace-nowrap">
                          {s.targetValue !== undefined
                            ? `${s.targetValue} ± ${s.mandatoryTolerance} ${s.expectedUnit}`
                            : s.expectedUnit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => void testUnsafeEdit()}
                  className="btn btn-sm"
                >
                  Test weakening Houston torque limit
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => void withdrawPartner()}
                  className="btn btn-danger btn-sm"
                >
                  Withdraw Nordic partner IP
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel space-y-3">
          <h3 className="panel-title">Create regional variant</h3>
          <p className="panel-sub">
            Branches a new version from the selected procedure while keeping core steps locked.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="branch-hub" className="label">
                Hub
              </label>
              <select
                id="branch-hub"
                value={branchHub}
                onChange={(e) => setBranchHub(e.target.value as HubLocation)}
                className="input"
              >
                {(Object.keys(GLOBAL_HUBS) as HubLocation[]).map((h) => (
                  <option key={h} value={h}>
                    {GLOBAL_HUBS[h].displayName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="branch-ver" className="label">
                Version tag
              </label>
              <input
                id="branch-ver"
                type="text"
                value={branchVersion}
                onChange={(e) => setBranchVersion(e.target.value)}
                className="input"
              />
            </div>
          </div>
          <div>
            <label htmlFor="variant-title" className="label">
              Added step title
            </label>
            <input
              id="variant-title"
              type="text"
              value={variantTitle}
              onChange={(e) => setVariantTitle(e.target.value)}
              className="input"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="variant-target" className="label">
                Target
              </label>
              <input
                id="variant-target"
                type="number"
                value={variantTarget}
                onChange={(e) => setVariantTarget(Number(e.target.value))}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="variant-tol" className="label">
                Tolerance (±)
              </label>
              <input
                id="variant-tol"
                type="number"
                value={variantTolerance}
                onChange={(e) => setVariantTolerance(Number(e.target.value))}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="variant-unit" className="label">
                Unit
              </label>
              <input
                id="variant-unit"
                type="text"
                value={variantUnit}
                onChange={(e) => setVariantUnit(e.target.value)}
                className="input"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void branchVariant()}
            className="btn btn-primary w-full"
          >
            Create variant
          </button>
        </section>

        <section className="panel space-y-3">
          <h3 className="panel-title">New procedure proposal</h3>
          <p className="panel-sub">
            Proposals start in review and require approval before publishing.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="prop-title" className="label">
                Title
              </label>
              <input
                id="prop-title"
                type="text"
                value={proposalTitle}
                onChange={(e) => setProposalTitle(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="prop-ver" className="label">
                Version
              </label>
              <input
                id="prop-ver"
                type="text"
                value={proposalVersion}
                onChange={(e) => setProposalVersion(e.target.value)}
                className="input"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prop-target" className="label">
                Core target (Nm)
              </label>
              <input
                id="prop-target"
                type="number"
                value={coreTarget}
                onChange={(e) => setCoreTarget(Number(e.target.value))}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="prop-tol" className="label">
                Tolerance (± Nm)
              </label>
              <input
                id="prop-tol"
                type="number"
                value={coreTolerance}
                onChange={(e) => setCoreTolerance(Number(e.target.value))}
                className="input"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void submitProposal()}
            className="btn btn-primary w-full"
          >
            Submit for review
          </button>
        </section>
      </div>
    </div>
  );
}
