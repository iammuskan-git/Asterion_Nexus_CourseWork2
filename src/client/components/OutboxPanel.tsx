import React from 'react';
import type { InspectionReport } from '@shared/domain';
import type { OfflineSyncBatchPayload, SyncAcknowledgement } from '@shared/contracts';

interface OutboxPanelProps {
  outbox: OfflineSyncBatchPayload[];
  receipts: SyncAcknowledgement[];
  committed: InspectionReport[];
  hasLastSynced: boolean;
  busy: boolean;
  onSync: () => void;
  onReplay: () => void;
}

export function OutboxPanel({
  outbox,
  receipts,
  committed,
  hasLastSynced,
  busy,
  onSync,
  onReplay,
}: OutboxPanelProps) {
  return (
    <section className="panel space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="panel-title">Outbox &amp; Sync ({outbox.length} queued)</h2>
          <p className="panel-sub">
            Queued inspections are stored locally until pushed to the server.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {hasLastSynced && (
            <button type="button" onClick={onReplay} disabled={busy} className="btn">
              Test duplicate replay
            </button>
          )}
          <button
            type="button"
            onClick={onSync}
            disabled={busy || outbox.length === 0}
            className="btn btn-primary"
          >
            Sync outbox
          </button>
        </div>
      </div>

      {outbox.length > 0 && (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Report</th>
                <th>Project</th>
                <th>Version</th>
                <th>Signed by</th>
                <th>Idempotency key</th>
              </tr>
            </thead>
            <tbody>
              {outbox.map((batch) => (
                <tr key={batch.idempotencyKey}>
                  <td className="mono">{batch.sealedReport.reportId}</td>
                  <td>{batch.sealedReport.projectCode}</td>
                  <td className="mono text-xs">{batch.sealedReport.procedureVersion}</td>
                  <td>{batch.sealedReport.clientSignature?.signerName}</td>
                  <td className="mono text-xs text-slate-500">
                    {batch.idempotencyKey.slice(0, 18)}...
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {receipts.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">Recent sync receipts</h3>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Status</th>
                  <th>Ledger block</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((ack, i) => (
                  <tr key={`${ack.idempotencyKey}-${i}`}>
                    <td className="mono">{ack.reportId}</td>
                    <td>
                      <span
                        className={`badge ${
                          ack.conflictDetected ? 'badge-amber' : 'badge-green'
                        }`}
                      >
                        {ack.finalSyncState}
                      </span>
                    </td>
                    <td className="mono">#{ack.ledgerIndex}</td>
                    <td className="text-xs text-slate-600">
                      {ack.duplicateIgnored
                        ? 'Duplicate ignored (idempotent replay)'
                        : ack.conflictRecord
                          ? `Conflict ${ack.conflictRecord.conflictId}: ${ack.conflictRecord.diffSummary}`
                          : `Receipt ${ack.ledgerReceiptHash.slice(0, 20)}...`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {committed.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-200">
          <h3 className="text-sm font-semibold text-slate-700">
            Synced reports ({committed.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Project</th>
                  <th>Procedure</th>
                  <th>Witness</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {committed.slice(0, 6).map((rep) => (
                  <tr key={rep.reportId}>
                    <td className="mono">{rep.reportId}</td>
                    <td>{rep.projectCode}</td>
                    <td className="mono text-xs">{rep.procedureVersion}</td>
                    <td>{rep.clientSignature?.signerName ?? '-'}</td>
                    <td>
                      <span
                        className={`badge ${
                          rep.syncState === 'COMMITTED_WITH_CONFLICT_FLAG'
                            ? 'badge-amber'
                            : 'badge-green'
                        }`}
                      >
                        {rep.syncState}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
