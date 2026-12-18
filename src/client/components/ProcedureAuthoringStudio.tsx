import React, { useEffect, useState } from 'react';
import {
  Lock,
  GitBranch,
  CheckCircle2,
  ShieldAlert,
  FilePlus2,
  Award,
  Scale,
} from 'lucide-react';
import {
  GLOBAL_HUBS,
  type EngineeringProcedure,
  type HubLocation,
  type UserProfile,
} from '@shared/domain';
import { apiClient } from '../edge-agent/apiClient';

interface ProcedureAuthoringStudioProps {
  currentUser: UserProfile;
  daylightMode: boolean;
  onDataChanged: () => void;
}

export const ProcedureAuthoringStudio: React.FC<
  ProcedureAuthoringStudioProps
> = ({ currentUser, daylightMode, onDataChanged }) => {
  const [procedures, setProcedures] = useState<EngineeringProcedure[]>([]);
  const [selectedProcId, setSelectedProcId] = useState<string>(
    'proc-14mw-v2-houston'
  );
  const [branchHub, setBranchHub] = useState<HubLocation>('STAVANGER');
  const [branchVersion, setBranchVersion] = useState('v2.5.0-NORTHSEA-ARCTIC');
  const [variantTitle, setVariantTitle] = useState(
    'Sub-Zero Nacelle De-Icing Ultrasonic Pre-Heat Verification'
  );
  const [variantSiteCondition, setVariantSiteCondition] = useState(
    'Ambient < -5°C Offshore Icing Advisory'
  );
  const [variantTarget, setVariantTarget] = useState<number>(15);
  const [variantTolerance, setVariantTolerance] = useState<number>(3);
  const [variantUnit, setVariantUnit] = useState('°C');

  // New Draft Proposal State (for Multi-Reviewer Consensus Demo)
  const [proposalTitle, setProposalTitle] = useState(
    '16 MW Next-Gen Floating Wind Subsea Mooring & Torque Protocol'
  );
  const [proposalVersion, setProposalVersion] = useState('v1.0.0-RC1');
  const [coreTargetTorque, setCoreTargetTorque] = useState<number>(2150);
  const [coreToleranceTorque, setCoreToleranceTorque] = useState<number>(20);

  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'err' | 'warn';
    msg: string;
  } | null>(null);

  const cardClass = daylightMode
    ? 'bg-white border border-slate-300 text-slate-900 shadow-sm'
    : 'bg-slate-900/90 border border-slate-800 text-slate-100';

  const inputClass = daylightMode
    ? 'bg-white border border-slate-400 text-slate-900 rounded-lg px-3 py-2 text-sm w-full'
    : 'bg-slate-950 border border-slate-700 text-slate-100 rounded-lg px-3 py-2 text-sm w-full';

  const loadProcedures = async () => {
    try {
      const { procedures: list } = await apiClient.listProcedures();
      setProcedures(list);
      if (list.length > 0 && !list.some((p) => p.procedureId === selectedProcId)) {
        setSelectedProcId(list[0].procedureId);
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Failed to load catalog.',
      });
    }
  };

  useEffect(() => {
    void loadProcedures();
  }, []);

  const selectedProc =
    procedures.find((p) => p.procedureId === selectedProcId) ?? procedures[0];

  const isSpecialist = currentUser.role === 'LEAD_SPECIALIST';

  const handleBranchRegionalVariant = async () => {
    if (!selectedProc) return;
    setFeedback(null);
    try {
      const { procedure } = await apiClient.branchVariant(
        selectedProc.procedureId,
        {
          newVersionTag: branchVersion,
          regionalHubId: branchHub,
          addedVariantSteps: [
            {
              stepNumber: selectedProc.steps.length + 1,
              kind: 'VARIANT',
              title: variantTitle,
              instruction: `Regional ${branchHub} engineering adaptation under ${variantSiteCondition}. All parent CoreStep safety invariants remain locked.`,
              safetyCritical: false,
              expectedUnit: variantUnit,
              siteCondition: variantSiteCondition,
              regionalHubId: branchHub,
              approvedByLead: currentUser.userId,
              operatingConditionTags: [branchHub, 'REGIONAL_ADAPTATION'],
              owningOrganisation: `Asterion ${branchHub} Hub`,
              ipLicenseClause: 'INTERNAL-CROSS-HUB-SHAREABLE',
              targetValue: variantTarget,
              mandatoryTolerance: variantTolerance,
            },
          ],
        }
      );
      await loadProcedures();
      setSelectedProcId(procedure.procedureId);
      onDataChanged();
      setFeedback({
        kind: 'ok',
        msg: `BR-01 Verified: Minted new immutable UUID (${procedure.procedureId}) & SHA-256 (${procedure.sha256Checksum.slice(0, 16)}...) preserving all parent CoreStep locks!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Variant branching blocked.',
      });
    }
  };

  /**
   * Deliberately attempts to weaken the parent Houston 1850 Nm ± 25 Nm CoreStep tolerance
   * to ± 120 Nm to prove BR-01 / Composite Invariant Lock blocks unsafe edits!
   */
  const handleTestWeakenedInvariantRejection = async () => {
    const houstonBase = procedures.find(
      (p) => p.procedureId === 'proc-14mw-v2-houston'
    );
    if (!houstonBase) return;
    setFeedback(null);
    try {
      await apiClient.createProcedure({
        title: 'Unsafe Attempt to Loosen Houston 14 MW Flange Torque Tolerance',
        globalVersion: 'v2.4.1-UNSAFE-OVERRIDE',
        equipmentSpec: houstonBase.equipmentSpec,
        authorHub: currentUser.homeHub,
        parentProcedureId: houstonBase.procedureId,
        steps: [
          {
            stepNumber: 1,
            kind: 'CORE',
            title: 'Tampered M64 Torque Step',
            instruction: 'Attempting to loosen tolerance from ±25 Nm to ±120 Nm',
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
      setFeedback({
        kind: 'warn',
        msg: `BR-01 Safety Invariant Lock Successfully Blocked Unsafe Edit: "${err instanceof Error ? err.message : 'Rejected'}"`,
      });
    }
  };

  const handleSubmitDraftForReview = async () => {
    setFeedback(null);
    try {
      const { procedure } = await apiClient.createProcedure({
        title: proposalTitle,
        globalVersion: proposalVersion,
        equipmentSpec: '16 MW Semi-Submersible Offshore Turbine',
        authorHub: currentUser.homeHub,
        publishImmediately: false,
        steps: [
          {
            stepNumber: 1,
            kind: 'CORE',
            title: 'M72 Primary Mooring & Flange Tension Invariant',
            instruction:
              'Apply calibrated hydraulic tensioner and verify bolt load within mandatory safety window.',
            safetyCritical: true,
            expectedUnit: 'Nm',
            invariantRuleId: `INV-16MW-${Date.now().toString().slice(-4)}`,
            immutableLock: true,
            targetValue: coreTargetTorque,
            mandatoryTolerance: coreToleranceTorque,
          },
        ],
      });
      await loadProcedures();
      setSelectedProcId(procedure.procedureId);
      setFeedback({
        kind: 'ok',
        msg: `Created proposal ${procedure.procedureId} in IN_REVIEW state. Submit peer review approval below to publish to WORM catalog.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Draft submission failed.',
      });
    }
  };

  const handleApproveAndPublish = async (procId: string) => {
    setFeedback(null);
    try {
      await apiClient.reviewProcedure(
        procId,
        'APPROVED',
        'Multi-reviewer technical consensus verified CoreStep tolerances.'
      );
      const { procedure } = await apiClient.publishProcedure(procId);
      await loadProcedures();
      onDataChanged();
      setFeedback({
        kind: 'ok',
        msg: `Published "${procedure.title}" (${procedure.globalVersion}) to WORM Catalog!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Publish gate blocked.',
      });
    }
  };

  const handlePartnerWithdrawal = async () => {
    setFeedback(null);
    try {
      const res = await apiClient.withdrawPartnerIp(
        'Nordic Subsea Partner Consortium'
      );
      await loadProcedures();
      onDataChanged();
      setFeedback({
        kind: 'warn',
        msg: `Legal Hold Executed: Quarantined ${res.affectedProcedures.length} partner-encumbered procedure(s) (${res.withdrawnStepCount} VariantStep removed) and minted IP-clean successor while preserving historical snapshots!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Partner IP withdrawal failed.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {!isSpecialist && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm">
          Viewing catalog in read-only mode as <strong>{currentUser.role}</strong>. Switch persona to <strong>Dr. Elena Vance (LEAD_SPECIALIST)</strong> in the top bar to author procedures, branch regional variants, or run BR-01 invariant tests.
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

      {/* Catalog & Selected Procedure Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`lg:col-span-5 p-5 rounded-2xl space-y-3 ${cardClass}`}>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-mono uppercase text-sky-400">
                IProcedureCatalog · BR-01
              </span>
              <h2 className="text-lg font-bold">
                Versioned WORM Procedure Repository ({procedures.length})
              </h2>
            </div>
          </div>

          <div className="space-y-2.5">
            {procedures.map((proc) => (
              <button
                key={proc.procedureId}
                type="button"
                onClick={() => setSelectedProcId(proc.procedureId)}
                className={`w-full text-left p-3.5 rounded-xl border transition cursor-pointer ${
                  selectedProc?.procedureId === proc.procedureId
                    ? 'border-sky-500 bg-sky-500/15'
                    : 'border-slate-700/70 hover:border-slate-600'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-sky-400">
                    {proc.globalVersion}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                      proc.status === 'PUBLISHED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : proc.status === 'IN_REVIEW'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {proc.status}
                  </span>
                </div>
                <div className="font-bold text-sm mt-1">{proc.title}</div>
                <div className="text-xs font-mono opacity-65 mt-1 truncate">
                  UUID: {proc.procedureId} · Hub: {proc.authorHub}
                </div>
                <div className="text-xs font-mono opacity-65 truncate">
                  SHA-256: {proc.sha256Checksum}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Selected Procedure Step Composite Hierarchy */}
        <div className={`lg:col-span-7 p-5 rounded-2xl space-y-4 ${cardClass}`}>
          {selectedProc && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-700/60 pb-3">
                <div>
                  <span className="text-xs font-mono text-emerald-400">
                    Composite Pattern: CoreStep (Locked) + VariantStep (Site Tuned)
                  </span>
                  <h3 className="text-lg font-bold mt-0.5">
                    {selectedProc.title}
                  </h3>
                  <div className="text-xs font-mono opacity-75 mt-1 break-all">
                    Immutable Digest: {selectedProc.sha256Checksum}
                  </div>
                  {selectedProc.parentProcedureId && (
                    <div className="text-xs font-mono text-sky-400 mt-0.5">
                      Parent Lineage: {selectedProc.parentProcedureId}
                    </div>
                  )}
                </div>

                {selectedProc.status === 'IN_REVIEW' && isSpecialist && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleApproveAndPublish(selectedProc.procedureId)
                    }
                    className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  >
                    <Award className="w-4 h-4" />
                    Approve Consensus & Publish WORM
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {selectedProc.steps.map((s) => (
                  <div
                    key={s.stepId}
                    className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                      s.kind === 'CORE'
                        ? 'border-amber-500/40 bg-amber-500/5'
                        : 'border-sky-500/40 bg-sky-500/5'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-sm">
                        Step #{s.stepNumber}: {s.title}
                      </span>
                      {s.kind === 'CORE' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono">
                          <Lock className="w-3 h-3" /> CORESTEP · {s.invariantRuleId} (
                          {s.targetValue} ± {s.mandatoryTolerance} {s.expectedUnit})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono">
                          VARIANT · {s.regionalHubId} · Owner: {s.owningOrganisation}
                        </span>
                      )}
                    </div>
                    <p className="opacity-85">{s.instruction}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  disabled={!isSpecialist}
                  onClick={handleTestWeakenedInvariantRejection}
                  className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 cursor-pointer disabled:opacity-40"
                >
                  <ShieldAlert className="w-4 h-4" />
                  Test BR-01 Guard: Attempt Weakening Houston 1850 Nm Torque Lock
                </button>

                <button
                  type="button"
                  disabled={!isSpecialist}
                  onClick={handlePartnerWithdrawal}
                  className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-semibold border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 cursor-pointer disabled:opacity-40"
                >
                  <Scale className="w-4 h-4" />
                  Execute Partner IP Legal Hold (Nordic Consortium)
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Authoring & Regional Variant Branching Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl space-y-4 ${cardClass}`}>
          <div>
            <span className="text-xs font-mono uppercase text-sky-400">
              Cross-Hub Reuse · VariantStep Branching
            </span>
            <h3 className="text-base font-bold">
              Branch Regional Hub Variant from Selected Base Spec
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Target Regional Hub
              </label>
              <select
                value={branchHub}
                onChange={(e) => setBranchHub(e.target.value as HubLocation)}
                className={inputClass}
              >
                {(Object.keys(GLOBAL_HUBS) as HubLocation[]).map((h) => (
                  <option key={h} value={h}>
                    {GLOBAL_HUBS[h].displayName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                New Immutable Version Tag
              </label>
              <input
                type="text"
                value={branchVersion}
                onChange={(e) => setBranchVersion(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              Regional VariantStep Title
            </label>
            <input
              type="text"
              value={variantTitle}
              onChange={(e) => setVariantTitle(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Target</label>
              <input
                type="number"
                value={variantTarget}
                onChange={(e) => setVariantTarget(Number(e.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Tolerance (±)
              </label>
              <input
                type="number"
                value={variantTolerance}
                onChange={(e) => setVariantTolerance(Number(e.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Unit</label>
              <input
                type="text"
                value={variantUnit}
                onChange={(e) => setVariantUnit(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!isSpecialist}
            onClick={handleBranchRegionalVariant}
            className="w-full inline-flex items-center justify-center gap-2 px-5 rounded-xl font-bold text-sm bg-sky-600 hover:bg-sky-500 text-white cursor-pointer disabled:opacity-40"
          >
            <GitBranch className="w-4 h-4" />
            Mint Regional Variant (New UUID + SHA-256)
          </button>
        </div>

        <div className={`p-5 rounded-2xl space-y-4 ${cardClass}`}>
          <div>
            <span className="text-xs font-mono uppercase text-emerald-400">
              Phase 2 Multi-Party Review · US-03
            </span>
            <h3 className="text-base font-bold">
              Author New Specification Proposal (Peer-Review Gate)
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">
                Procedure Title
              </label>
              <input
                type="text"
                value={proposalTitle}
                onChange={(e) => setProposalTitle(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Version Tag
              </label>
              <input
                type="text"
                value={proposalVersion}
                onChange={(e) => setProposalVersion(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Locked CoreStep Target Torque (Nm)
              </label>
              <input
                type="number"
                value={coreTargetTorque}
                onChange={(e) => setCoreTargetTorque(Number(e.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Mandatory Safety Tolerance (± Nm)
              </label>
              <input
                type="number"
                value={coreToleranceTorque}
                onChange={(e) => setCoreToleranceTorque(Number(e.target.value))}
                className={inputClass}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!isSpecialist}
            onClick={handleSubmitDraftForReview}
            className="w-full inline-flex items-center justify-center gap-2 px-5 rounded-xl font-bold text-sm bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-40"
          >
            <FilePlus2 className="w-4 h-4" />
            Submit Proposal to Multi-Reviewer Queue
          </button>

          <div className="text-xs opacity-75 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            Proposals enter IN_REVIEW and require explicit peer-review approval before sealing in WORM catalog.
          </div>
        </div>
      </div>
    </div>
  );
};
