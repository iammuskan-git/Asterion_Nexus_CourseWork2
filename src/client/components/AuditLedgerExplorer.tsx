import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Link2,
  History,
  FileDown,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import type {
  AuditRecord,
  ClientProject,
  ForensicDossier,
  HistoricalSnapshot,
  InspectionReport,
  UserProfile,
} from '@shared/domain';
import { apiClient } from '../edge-agent/apiClient';

interface AuditLedgerExplorerProps {
  currentUser: UserProfile;
  projects: ClientProject[];
  daylightMode: boolean;
}

export const AuditLedgerExplorer: React.FC<AuditLedgerExplorerProps> = ({
  currentUser,
  projects,
  daylightMode,
}) => {
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [chainStatus, setChainStatus] = useState<{
    valid: boolean;
    checkedCount: number;
    genesisHash: string;
    headHash: string;
  } | null>(null);
  const [reports, setReports] = useState<InspectionReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>('');
  const [snapshot, setSnapshot] = useState<HistoricalSnapshot | null>(null);

  const [dossierProjectId, setDossierProjectId] =
    useState<string>('proj-northsea-14mw');
  const [dossier, setDossier] = useState<ForensicDossier | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cardClass = daylightMode
    ? 'bg-white border border-slate-300 text-slate-900 shadow-sm'
    : 'bg-slate-900/90 border border-slate-800 text-slate-100';

  const inputClass = daylightMode
    ? 'bg-white border border-slate-400 text-slate-900 rounded-lg px-3 py-2 text-sm w-full'
    : 'bg-slate-950 border border-slate-700 text-slate-100 rounded-lg px-3 py-2 text-sm w-full';

  const loadLedger = async () => {
    setErrorMsg(null);
    try {
      const [ledgerRes, repRes] = await Promise.all([
        apiClient.getAuditLedger(),
        apiClient.listInspections(),
      ]);
      setRecords(ledgerRes.records);
      setChainStatus(ledgerRes.chainStatus);
      setReports(repRes.reports);
      if (repRes.reports.length > 0 && !selectedReportId) {
        setSelectedReportId(repRes.reports[0].reportId);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load WORM audit ledger.'
      );
    }
  };

  useEffect(() => {
    void loadLedger();
  }, []);

  const handleReconstructSnapshot = async () => {
    if (!selectedReportId) return;
    setErrorMsg(null);
    try {
      const res = await apiClient.getHistoricalSnapshot(selectedReportId);
      setSnapshot(res.snapshot);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Historical snapshot reconstruction failed.'
      );
    }
  };

  const handleGenerateDossier = async () => {
    setErrorMsg(null);
    try {
      const res = await apiClient.getForensicDossier(dossierProjectId);
      setDossier(res.dossier);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Forensic dossier requires AUDITOR, PROJECT_MANAGER, or DIRECTOR authority.'
      );
    }
  };

  const handleDownloadDossierJson = () => {
    if (!dossier) return;
    const blob = new Blob([JSON.stringify(dossier, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asterion-forensic-dossier-${dossier.project.projectCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const canExportDossier = ['AUDITOR', 'DIRECTOR', 'PROJECT_MANAGER'].includes(
    currentUser.role
  );

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-4 rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300 text-sm">
          {errorMsg}
        </div>
      )}

      {/* Chain Integrity Header (BR-06 & NFR-05) */}
      <div className={`p-5 rounded-2xl ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-mono uppercase text-emerald-400">
              IAuditLedger · BR-06 Append-Only WORM Storage + PL/pgSQL Triggers
            </span>
            <h2 className="text-lg font-bold mt-0.5">
              Cryptographic Merkle Hash-Chain Audit Verifier
            </h2>
          </div>

          <button
            type="button"
            onClick={() => void loadLedger()}
            className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Re-Verify Entire WORM Merkle Chain
          </button>
        </div>

        {chainStatus && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
              <div className="text-emerald-400 font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                CHAIN INTEGRITY: {chainStatus.valid ? 'VERIFIED INTACT' : 'BROKEN'}
              </div>
              <div className="mt-1 opacity-80">
                {chainStatus.checkedCount} immutable blocks verified (10-yr WORM retention)
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-200">
              <div className="text-sky-400 font-bold">GENESIS MERKLE BLOCK #1</div>
              <div className="mt-1 truncate opacity-80">
                {chainStatus.genesisHash}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-200">
              <div className="text-amber-400 font-bold">
                CURRENT HEAD BLOCK #{chainStatus.checkedCount}
              </div>
              <div className="mt-1 truncate opacity-80">{chainStatus.headHash}</div>
            </div>
          </div>
        )}
      </div>

      {/* Temporal Historical Snapshot & Court-Defensible Forensic Dossier */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl space-y-4 ${cardClass}`}>
          <div>
            <span className="text-xs font-mono uppercase text-sky-400">
              Figure 4.0 · HistoricalSnapshot Reconstructor
            </span>
            <h3 className="text-base font-bold">
              Point-in-Time Temporal Audit Reconstruction (UC-06)
            </h3>
          </div>

          <div className="flex gap-2">
            <select
              value={selectedReportId}
              onChange={(e) => setSelectedReportId(e.target.value)}
              className={inputClass}
            >
              {reports.map((r) => (
                <option key={r.reportId} value={r.reportId}>
                  {r.reportId} · {r.projectCode} ({r.procedureVersion})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleReconstructSnapshot}
              className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white shrink-0 cursor-pointer"
            >
              <History className="w-4 h-4" />
              Reconstruct
            </button>
          </div>

          {snapshot && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs space-y-2 font-mono">
              <div className="flex items-center justify-between text-emerald-400 font-bold">
                <span>SNAPSHOT {snapshot.snapshotId.slice(0, 18)}</span>
                <span>UTC {snapshot.queriedTimestamp.slice(0, 19)}</span>
              </div>
              <div>
                Exact Spec at Execution: {snapshot.exactProcedureAtTime.title} (
                {snapshot.exactProcedureAtTime.globalVersion})
              </div>
              <div>
                Engineer Cert Valid at Execution:{' '}
                <strong className="text-emerald-400">
                  {String(snapshot.engineerCertValidAtTime).toUpperCase()}
                </strong>{' '}
                (Exp: {snapshot.engineerCertExpiryAtTime.slice(0, 10)})
              </div>
              <div>
                Signature Non-Repudiation Seal:{' '}
                <strong className="text-emerald-400">
                  {snapshot.signatureTamperEvidentValid
                    ? 'CRYPTOGRAPHICALLY VERIFIED'
                    : 'INVALID'}
                </strong>
              </div>
              {snapshot.report.clientSignature?.signatureImageDataUrl && (
                <img
                  src={snapshot.report.clientSignature.signatureImageDataUrl}
                  alt="Sealed witness signature"
                  className="h-16 rounded border border-slate-700 bg-white mt-1"
                />
              )}
              <div className="break-all opacity-75">
                Ledger Merkle Proof: {snapshot.ledgerMerkleProof}
              </div>
            </div>
          )}
        </div>

        <div className={`p-5 rounded-2xl space-y-4 ${cardClass}`}>
          <div>
            <span className="text-xs font-mono uppercase text-purple-400">
              Figure 5.0 · Regulatory Forensic Export
            </span>
            <h3 className="text-base font-bold">
              Court-Defensible Forensic Dossier Generator
            </h3>
          </div>

          {!canExportDossier && (
            <div className="text-xs text-amber-300">
              Switch persona to <strong>Priya Nair (AUDITOR)</strong> or <strong>Marcus Sterling-Hayes (DIRECTOR)</strong> to export regulatory dossiers.
            </div>
          )}

          <div className="flex gap-2">
            <select
              value={dossierProjectId}
              onChange={(e) => setDossierProjectId(e.target.value)}
              className={inputClass}
            >
              {projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  [{p.operatingHub}] {p.projectCode} — {p.siteName}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!canExportDossier}
              onClick={handleGenerateDossier}
              className="inline-flex items-center gap-2 px-4 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shrink-0 cursor-pointer disabled:opacity-40"
            >
              Generate Dossier
            </button>
          </div>

          {dossier && (
            <div className="p-4 rounded-xl bg-slate-950 border border-purple-500/40 text-slate-200 text-xs font-mono space-y-2">
              <div className="flex items-center justify-between text-purple-300 font-bold">
                <span>FORENSIC DOSSIER {dossier.dossierId.slice(0, 18)}</span>
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> SEALED
                </span>
              </div>
              <div>
                Project: {dossier.project.projectCode} ({dossier.project.regulatoryBody})
              </div>
              <div>
                Verified Snapshots Included: {dossier.snapshots.length} | WORM Blocks
                Checked: {dossier.chainVerification.totalLedgerBlocksChecked}
              </div>
              <div className="break-all opacity-80">
                Master Dossier SHA-256: {dossier.dossierDigestSHA256}
              </div>
              <button
                type="button"
                onClick={handleDownloadDossierJson}
                className="!min-h-10 inline-flex items-center gap-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-sans font-bold cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                Download Signed JSON Forensic Dossier
              </button>
            </div>
          )}
        </div>
      </div>

      {/* WORM Append-Only Merkle Block Stream */}
      <div className={`p-5 rounded-2xl space-y-3 ${cardClass}`}>
        <div className="flex items-center gap-2">
          <Link2 className="w-5 h-5 text-emerald-400" />
          <h3 className="text-lg font-bold">
            Immutable WORM Audit Ledger Stream ({records.length} Blocks)
          </h3>
        </div>

        <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
          {records.map((rec) => (
            <div
              key={rec.transactionUUID}
              className="p-3.5 rounded-xl border border-slate-700/70 bg-slate-950/40 text-xs font-mono space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-emerald-400">
                  BLOCK #{rec.ledgerIndex} · {rec.eventType} [{rec.hub}]
                </span>
                <span className="opacity-70">{rec.timestampUTC}</span>
              </div>
              <div className="font-sans text-sm">{rec.summary}</div>
              <div className="opacity-65 break-all">
                PrevHash: {rec.previousHash.slice(0, 28)}... → MerkleProof:{' '}
                {rec.merkleProof}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
