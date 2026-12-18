import React, { useEffect, useState } from 'react';
import type {
  ClientProject,
  InspectionReport,
  SignatureStrokePoint,
  UserProfile,
} from '@shared/domain';
import type {
  OfflineInspectionBundle,
  OfflineSyncBatchPayload,
  SyncAcknowledgement,
} from '@shared/contracts';
import { api, isOfflineNow, getToken, setToken } from '../lib/api';
import { localStore, type StoredRecordInfo } from '../lib/storage';
import { sealInspectionOffline, type StepDraft } from '../lib/seal';
import { SignaturePad } from '../components/SignaturePad';
import { OutboxPanel } from '../components/OutboxPanel';
import { Notice, type NoticeState } from '../components/Notice';

interface InspectionsPageProps {
  currentUser: UserProfile;
  projects: ClientProject[];
  isOffline: boolean;
  onOutboxChange: (count: number) => void;
  onChanged: () => void;
}

function makeSampleCaptureSvg(
  stepNumber: number,
  title: string,
  reading: number | null,
  unit: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120" viewBox="0 0 360 120">
    <rect width="360" height="120" fill="#f8fafc" stroke="#cbd5e1"/>
    <path d="M12 88 L60 86 L78 36 L96 96 L114 62 L140 88 L212 88 L230 30 L248 92 L348 88" stroke="#1d4ed8" stroke-width="2" fill="none"/>
    <text x="12" y="20" fill="#334155" font-family="monospace" font-size="11">Step ${stepNumber}: ${title.slice(0, 36)}</text>
    <text x="12" y="109" fill="#065f46" font-family="monospace" font-size="11">Reading: ${reading ?? 'N/A'} ${unit} (${new Date().toISOString().slice(11, 19)} UTC)</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export function InspectionsPage({
  currentUser,
  projects,
  isOffline,
  onOutboxChange,
  onChanged,
}: InspectionsPageProps) {
  const [selectedProjectId, setSelectedProjectId] = useState(
    projects[0]?.projectId ?? 'proj-northsea-14mw'
  );
  const [activeBundle, setActiveBundle] = useState<OfflineInspectionBundle | null>(null);
  const [cachedBundles, setCachedBundles] = useState<OfflineInspectionBundle[]>([]);
  const [drafts, setDrafts] = useState<Record<number, StepDraft>>({});
  const [signerName, setSignerName] = useState('Alistair Sterling');
  const [signerRole, setSignerRole] = useState('Client On-Site Commissioning Authority');
  const [signerOrg, setSignerOrg] = useState('Caledonia Offshore Wind Ventures Ltd');
  const [strokes, setStrokes] = useState<SignatureStrokePoint[][]>([]);
  const [signatureUrl, setSignatureUrl] = useState('');

  const [outbox, setOutbox] = useState<OfflineSyncBatchPayload[]>([]);
  const [lastSynced, setLastSynced] = useState<OfflineSyncBatchPayload | null>(null);
  const [receipts, setReceipts] = useState<SyncAcknowledgement[]>([]);
  const [committed, setCommitted] = useState<InspectionReport[]>([]);
  const [rawInfo, setRawInfo] = useState<StoredRecordInfo[]>([]);
  const [showStorage, setShowStorage] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDraft = async (bundle: OfflineInspectionBundle) => {
    const saved = await localStore.load<Record<number, StepDraft>>(
      'draft_inspections',
      bundle.project.projectId
    );
    if (saved && Object.keys(saved).length > 0) {
      setDrafts(saved);
      return;
    }
    const fresh: Record<number, StepDraft> = {};
    for (const s of bundle.procedure.steps) {
      fresh[s.stepNumber] = {
        stepRefNumber: s.stepNumber,
        stepTitle: s.title,
        stepKind: s.kind,
        measuredReading: s.targetValue ?? null,
        expectedUnit: s.expectedUnit,
        checklistCompleted: true,
        notes:
          s.kind === 'CORE'
            ? `Checked against ${s.invariantRuleId} (±${s.mandatoryTolerance} ${s.expectedUnit}).`
            : `Checked ${s.regionalHubId} site step.`,
      };
    }
    setDrafts(fresh);
  };

  const refreshLocal = async () => {
    const [bundles, queued, info] = await Promise.all([
      localStore.list<OfflineInspectionBundle>('offline_bundles'),
      localStore.list<OfflineSyncBatchPayload>('sync_outbox_queue'),
      localStore.listRawInfo(),
    ]);
    setCachedBundles(bundles);
    setOutbox(queued);
    setRawInfo(info);
    onOutboxChange(queued.length);

    const match = bundles.find((b) => b.project.projectId === selectedProjectId);
    if (match) {
      setActiveBundle(match);
      await loadDraft(match);
    }
  };

  const refreshCommitted = async () => {
    if (isOfflineNow()) return;
    try {
      const { reports } = await api.listInspections();
      setCommitted(reports);
    } catch {
      // Keep previous list while offline
    }
  };

  useEffect(() => {
    void refreshLocal();
    void refreshCommitted();
  }, [selectedProjectId, isOffline]);

  const cacheBundle = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const { bundle } = await api.downloadBundle(selectedProjectId);
      await localStore.save('offline_bundles', bundle.project.projectId, bundle);
      setActiveBundle(bundle);
      await loadDraft(bundle);
      await refreshLocal();
      setNotice({
        type: 'ok',
        text: `Saved ${bundle.procedure.globalVersion} for offline use (encrypted in IndexedDB).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to download bundle.',
      });
    } finally {
      setBusy(false);
    }
  };

  const updateStep = async (stepNumber: number, patch: Partial<StepDraft>) => {
    const current = drafts[stepNumber];
    if (!current || !activeBundle) return;
    const next = { ...drafts, [stepNumber]: { ...current, ...patch } };
    setDrafts(next);
    await localStore.save('draft_inspections', activeBundle.project.projectId, next);
    setRawInfo(await localStore.listRawInfo());
  };

  const handleFileUpload = (
    stepNumber: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void updateStep(stepNumber, { sensorPhotoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const sealAndQueue = async () => {
    if (!activeBundle) return;
    if (strokes.length === 0) {
      setNotice({ type: 'warn', text: 'Please add a client signature before saving.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const batch = await sealInspectionOffline({
        project: activeBundle.project,
        procedure: activeBundle.procedure,
        engineerId: currentUser.userId,
        engineerName: currentUser.fullName,
        observations: activeBundle.procedure.steps.map((s) => drafts[s.stepNumber]),
        signerName,
        signerRole,
        signerOrg,
        strokes,
        signatureImageDataUrl: signatureUrl,
      });
      await localStore.save('sync_outbox_queue', batch.idempotencyKey, batch);
      await localStore.remove('draft_inspections', activeBundle.project.projectId);
      await refreshLocal();
      setNotice({
        type: 'ok',
        text: `Signed and queued report ${batch.sealedReport.reportId} locally.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to seal report.',
      });
    } finally {
      setBusy(false);
    }
  };

  const syncOutbox = async () => {
    if (isOfflineNow()) {
      setNotice({ type: 'warn', text: 'Go back online before syncing the outbox.' });
      return;
    }
    if (outbox.length === 0) return;

    setBusy(true);
    setNotice(null);
    try {
      const newReceipts: SyncAcknowledgement[] = [];
      for (const batch of outbox) {
        const { ack } = await api.pushSyncBatch(batch);
        newReceipts.push(ack);
        setLastSynced(batch);
        await localStore.remove('sync_outbox_queue', batch.idempotencyKey);
      }
      setReceipts((prev) => [...newReceipts, ...prev]);
      await refreshLocal();
      await refreshCommitted();
      onChanged();

      const hasConflict = newReceipts.some((a) => a.conflictDetected);
      setNotice({
        type: hasConflict ? 'warn' : 'ok',
        text: hasConflict
          ? 'Synced with conflict flag: server procedure changed while offline. Check Scheduling to review.'
          : `Synced ${newReceipts.length} report(s) to the server.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const replayLast = async () => {
    if (!lastSynced) return;
    if (isOfflineNow()) {
      setNotice({ type: 'warn', text: 'Go back online to test replay.' });
      return;
    }
    setBusy(true);
    try {
      const { ack } = await api.pushSyncBatch(lastSynced);
      setReceipts((prev) => [ack, ...prev]);
      setNotice({
        type: 'info',
        text: `Replayed ${ack.idempotencyKey.slice(0, 18)}... duplicateIgnored=${String(ack.duplicateIgnored)}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Replay failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const simulateConcurrentUpdate = async () => {
    if (!activeBundle) return;
    setBusy(true);
    const savedToken = getToken();
    try {
      await api.login('elena.vance@asterion-nexus.io');
      const newVersion = `v2.${Math.floor(5 + Math.random() * 89)}.0-HOTFIX`;
      await api.branchVariant(
        activeBundle.procedure.procedureId,
        {
          newVersionTag: newVersion,
          regionalHubId: activeBundle.project.operatingHub,
          addedVariantSteps: [
            {
              stepNumber: activeBundle.procedure.steps.length + 1,
              kind: 'VARIANT',
              title: 'High-Gale Nacelle Damper Check',
              instruction: 'Added on server while this device was offline.',
              safetyCritical: false,
              expectedUnit: 'bar',
              siteCondition: 'Beaufort > 8',
              regionalHubId: activeBundle.project.operatingHub,
              approvedByLead: 'usr-ls-houston',
              operatingConditionTags: ['HOTFIX'],
              owningOrganisation: 'Asterion Houston Hub',
              ipLicenseClause: 'INTERNAL-CROSS-HUB-SHAREABLE',
              targetValue: 18,
              mandatoryTolerance: 3,
            },
          ],
        },
        true
      );
      setNotice({
        type: 'warn',
        text: `Server updated to ${newVersion}. Seal and sync your cached ${activeBundle.procedure.globalVersion} report to trigger conflict review.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not simulate update.',
      });
    } finally {
      setToken(savedToken);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Notice notice={notice} />

      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="panel-title">1. Download checklist for offline use</h2>
            <p className="panel-sub">
              Bundles and drafts are encrypted locally with AES-256-GCM in IndexedDB.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowStorage((v) => !v)}
            className="btn btn-sm"
          >
            {showStorage ? 'Hide local storage' : `View local storage (${rawInfo.length})`}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div className="md:col-span-2">
            <label htmlFor="insp-project" className="label">
              Project
            </label>
            <select
              id="insp-project"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="input"
            >
              {projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  [{p.operatingHub}] {p.projectCode} - {p.siteName}
                  {p.redacted ? ' (Restricted)' : ` (${p.clientName})`}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => void cacheBundle()}
            disabled={busy || isOffline}
            className="btn btn-primary"
          >
            Save for offline
          </button>
        </div>

        {cachedBundles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Saved locally:</span>
            {cachedBundles.map((b) => (
              <button
                key={b.project.projectId}
                type="button"
                onClick={() => {
                  setSelectedProjectId(b.project.projectId);
                  setActiveBundle(b);
                  void loadDraft(b);
                }}
                className={`btn btn-sm ${
                  activeBundle?.project.projectId === b.project.projectId
                    ? 'badge-blue'
                    : ''
                }`}
              >
                {b.project.projectCode} ({b.procedure.globalVersion})
              </button>
            ))}
          </div>
        )}

        {showStorage && (
          <div className="overflow-x-auto border-t border-slate-200 pt-3">
            {rawInfo.length === 0 ? (
              <p className="text-xs text-slate-500">No encrypted records saved yet.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Key</th>
                    <th>Size</th>
                    <th>IV / Ciphertext</th>
                  </tr>
                </thead>
                <tbody>
                  {rawInfo.map((row) => (
                    <tr key={`${row.store}-${row.id}`}>
                      <td className="mono text-xs">{row.store}</td>
                      <td className="mono text-xs">{row.id}</td>
                      <td className="mono text-xs">{row.bytes} B</td>
                      <td className="mono text-xs text-slate-500 break-all">
                        {row.ivBase64} | {row.ciphertextPreview}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>

      {activeBundle ? (
        <section className="panel space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h2 className="panel-title">2. {activeBundle.procedure.title}</h2>
              <p className="panel-sub mono text-xs">
                {activeBundle.procedure.globalVersion} · SHA-256:{' '}
                {activeBundle.procedure.sha256Checksum.slice(0, 24)}...
                {isOffline ? ' · Working offline' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void simulateConcurrentUpdate()}
              disabled={busy}
              className="btn btn-sm"
            >
              Simulate server update
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {activeBundle.procedure.steps.map((step) => {
              const obs = drafts[step.stepNumber];
              const hasTarget =
                step.targetValue !== undefined && step.mandatoryTolerance !== undefined;
              const reading = obs?.measuredReading;
              const ok =
                !hasTarget ||
                (reading !== null &&
                  reading !== undefined &&
                  !Number.isNaN(reading) &&
                  Math.abs(reading - step.targetValue!) <= step.mandatoryTolerance!);

              return (
                <div key={step.stepId} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      {step.stepNumber}. {step.title}
                    </div>
                    <span
                      className={`badge ${
                        step.kind === 'CORE' ? 'badge-amber' : 'badge-blue'
                      }`}
                    >
                      {step.kind === 'CORE'
                        ? `Core (${step.invariantRuleId})`
                        : `Variant (${step.regionalHubId})`}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600">{step.instruction}</p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
                    <div>
                      <label htmlFor={`step-val-${step.stepNumber}`} className="label">
                        Reading ({step.expectedUnit})
                        {hasTarget ? ` - target ${step.targetValue} ± ${step.mandatoryTolerance}` : ''}
                      </label>
                      <input
                        id={`step-val-${step.stepNumber}`}
                        type="number"
                        step="any"
                        value={obs?.measuredReading ?? ''}
                        onChange={(e) =>
                          void updateStep(step.stepNumber, {
                            measuredReading:
                              e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="input"
                      />
                      {hasTarget && (
                        <p
                          className={`text-xs mt-1 font-medium ${
                            ok ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {ok ? 'Within tolerance' : 'Out of tolerance'}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor={`step-note-${step.stepNumber}`} className="label">
                        Notes
                      </label>
                      <input
                        id={`step-note-${step.stepNumber}`}
                        type="text"
                        value={obs?.notes ?? ''}
                        onChange={(e) =>
                          void updateStep(step.stepNumber, { notes: e.target.value })
                        }
                        className="input"
                      />
                    </div>

                    <div className="space-y-2">
                      <span className="label">Photo / sensor evidence</span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void updateStep(step.stepNumber, {
                              sensorPhotoDataUrl: makeSampleCaptureSvg(
                                step.stepNumber,
                                step.title,
                                obs?.measuredReading ?? null,
                                step.expectedUnit
                              ),
                            })
                          }
                          className="btn btn-sm"
                        >
                          Add sample trace
                        </button>
                        <label className="btn btn-sm cursor-pointer">
                          Upload image
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleFileUpload(step.stepNumber, e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {obs?.sensorPhotoDataUrl && (
                        <img
                          src={obs.sensorPhotoDataUrl}
                          alt={`Step ${step.stepNumber} evidence`}
                          className="h-16 rounded border border-slate-300 object-cover"
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <h3 className="panel-title">3. Client sign-off</h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="signer-name" className="label">
                  Name
                </label>
                <input
                  id="signer-name"
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="signer-role" className="label">
                  Role
                </label>
                <input
                  id="signer-role"
                  type="text"
                  value={signerRole}
                  onChange={(e) => setSignerRole(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="signer-org" className="label">
                  Organisation
                </label>
                <input
                  id="signer-org"
                  type="text"
                  value={signerOrg}
                  onChange={(e) => setSignerOrg(e.target.value)}
                  className="input"
                />
              </div>
            </div>

            <SignaturePad
              onChange={(s, url) => {
                setStrokes(s);
                setSignatureUrl(url);
              }}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void sealAndQueue()}
                disabled={busy}
                className="btn btn-primary"
              >
                Sign &amp; save to outbox
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="panel text-sm text-slate-600">
          Select a project above and click <strong>Save for offline</strong> to load its checklist.
        </section>
      )}

      <OutboxPanel
        outbox={outbox}
        receipts={receipts}
        committed={committed}
        hasLastSynced={Boolean(lastSynced)}
        busy={busy}
        onSync={() => void syncOutbox()}
        onReplay={() => void replayLast()}
      />
    </div>
  );
}
