import React, { useEffect, useState } from 'react';
import type {
  AuditRecord,
  ClientProject,
  ForensicDossier,
  HistoricalSnapshot,
  InspectionReport,
  UserProfile,
} from '@shared/domain';
import { api } from '../lib/api';
import { Notice, type NoticeState } from '../components/Notice';

interface AuditPageProps {
  currentUser: UserProfile;
  projects: ClientProject[];
}

export function AuditPage({ currentUser, projects }: AuditPageProps) {
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [chain, setChain] = useState<{
    valid: boolean;
    checkedCount: number;
    genesisHash: string;
    headHash: string;
  } | null>(null);
  const [reports, setReports] = useState<InspectionReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState('');
  const [snapshot, setSnapshot] = useState<HistoricalSnapshot | null>(null);
  const [dossierProjectId, setDossierProjectId] = useState('proj-northsea-14mw');
  const [dossier, setDossier] = useState<ForensicDossier | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const canExport = ['AUDITOR', 'DIRECTOR', 'PROJECT_MANAGER'].includes(
    currentUser.role
  );

  const load = async () => {
    setNotice(null);
    try {
      const [ledgerRes, repRes] = await Promise.all([
        api.getAuditLedger(),
        api.listInspections(),
      ]);
      setRecords(ledgerRes.records);
      setChain(ledgerRes.chainStatus);
      setReports(repRes.reports);
      if (repRes.reports.length > 0 && !selectedReportId) {
        setSelectedReportId(repRes.reports[0].reportId);
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load audit log.',
      });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const loadSnapshot = async () => {
    if (!selectedReportId) return;
    setNotice(null);
    try {
      const res = await api.getSnapshot(selectedReportId);
      setSnapshot(res.snapshot);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Snapshot lookup failed.',
      });
    }
  };

  const buildDossier = async () => {
    setNotice(null);
    try {
      const res = await api.getDossier(dossierProjectId);
      setDossier(res.dossier);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Dossier export denied.',
      });
    }
  };

  const downloadDossier = () => {
    if (!dossier) return;
    const blob = new Blob([JSON.stringify(dossier, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asterion-dossier-${dossier.project.projectCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Notice notice={notice} />

      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="panel-title">Audit chain verification</h2>
            <p className="panel-sub">
              Append-only ledger enforced by PostgreSQL triggers and SHA-256 hash chaining.
            </p>
          </div>
          <button type="button" onClick={() => void load()} className="btn">
            Verify chain
          </button>
        </div>

        {chain && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-200 rounded p-3 bg-slate-50">
              <div className="text-slate-500">Status</div>
              <div className="mt-1">
                <span className={`badge ${chain.valid ? 'badge-green' : 'badge-red'}`}>
                  {chain.valid ? 'Intact' : 'Broken'}
                </span>
                <span className="ml-2 text-slate-700">{chain.checkedCount} entries</span>
              </div>
            </div>
            <div className="border border-slate-200 rounded p-3 bg-slate-50">
              <div className="text-slate-500">Genesis hash (#1)</div>
              <div className="mono mt-1 truncate">{chain.genesisHash}</div>
            </div>
            <div className="border border-slate-200 rounded p-3 bg-slate-50">
              <div className="text-slate-500">Latest hash (#{chain.checkedCount})</div>
              <div className="mono mt-1 truncate">{chain.headHash}</div>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel space-y-3">
          <h3 className="panel-title">Historical snapshot</h3>
          <div className="flex gap-2 items-end">
            <div className="flex-1 min-w-0">
              <label htmlFor="audit-report" className="label">
                Report
              </label>
              <select
                id="audit-report"
                value={selectedReportId}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="input"
              >
                {reports.map((r) => (
                  <option key={r.reportId} value={r.reportId}>
                    {r.reportId} - {r.projectCode} ({r.procedureVersion})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" onClick={() => void loadSnapshot()} className="btn btn-primary">
              Load
            </button>
          </div>

          {snapshot && (
            <div className="border border-slate-200 rounded p-3 bg-slate-50 text-xs space-y-1.5">
              <div>
                <strong>Procedure:</strong> {snapshot.exactProcedureAtTime.title} (
                {snapshot.exactProcedureAtTime.globalVersion})
              </div>
              <div>
                <strong>Engineer cert valid:</strong>{' '}
                {snapshot.engineerCertValidAtTime ? 'Yes' : 'No'} (expires{' '}
                {snapshot.engineerCertExpiryAtTime.slice(0, 10)})
              </div>
              <div>
                <strong>Signature check:</strong>{' '}
                {snapshot.signatureTamperEvidentValid ? 'Valid' : 'Invalid'}
              </div>
              {snapshot.report.clientSignature?.signatureImageDataUrl && (
                <img
                  src={snapshot.report.clientSignature.signatureImageDataUrl}
                  alt="Client signature"
                  className="h-14 border border-slate-300 rounded bg-white mt-1"
                />
              )}
              <div className="mono text-slate-500 break-all">
                Proof: {snapshot.ledgerMerkleProof}
              </div>
            </div>
          )}
        </section>

        <section className="panel space-y-3">
          <h3 className="panel-title">Export dossier</h3>
          {!canExport && (
            <p className="text-xs text-amber-800">
              Switch to Auditor, Project Manager, or Director to export a dossier.
            </p>
          )}
          <div className="flex gap-2 items-end">
            <div className="flex-1 min-w-0">
              <label htmlFor="audit-project" className="label">
                Project
              </label>
              <select
                id="audit-project"
                value={dossierProjectId}
                onChange={(e) => setDossierProjectId(e.target.value)}
                className="input"
              >
                {projects.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    [{p.operatingHub}] {p.projectCode} - {p.siteName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => void buildDossier()}
              className="btn btn-primary"
            >
              Generate
            </button>
          </div>

          {dossier && (
            <div className="border border-slate-200 rounded p-3 bg-slate-50 text-xs space-y-2">
              <div>
                <strong>{dossier.project.projectCode}</strong> ({dossier.project.regulatoryBody})
              </div>
              <div>
                {dossier.snapshots.length} snapshot(s),{' '}
                {dossier.chainVerification.totalLedgerBlocksChecked} ledger entries verified.
              </div>
              <div className="mono text-slate-500 break-all">
                SHA-256: {dossier.dossierDigestSHA256}
              </div>
              <button type="button" onClick={downloadDossier} className="btn btn-sm">
                Download JSON
              </button>
            </div>
          )}
        </section>
      </div>

      <section className="panel space-y-3">
        <h2 className="panel-title">Ledger entries ({records.length})</h2>
        <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Time (UTC)</th>
                <th>Event</th>
                <th>Hub</th>
                <th>Summary</th>
                <th>Hash</th>
              </tr>
            </thead>
            <tbody>
              {records.map((rec) => (
                <tr key={rec.transactionUUID}>
                  <td className="mono">{rec.ledgerIndex}</td>
                  <td className="mono text-xs whitespace-nowrap">
                    {rec.timestampUTC.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td>
                    <span className="badge">{rec.eventType}</span>
                  </td>
                  <td className="text-xs">{rec.hub}</td>
                  <td className="text-xs text-slate-700">{rec.summary}</td>
                  <td className="mono text-xs text-slate-500 whitespace-nowrap">
                    {rec.merkleProof.slice(0, 14)}...
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
