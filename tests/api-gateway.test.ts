import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createAsterionServer } from '@server/app';
import { sealInspectionOffline } from '@client/edge-agent/LocalCryptoHasher';
import { createIsolatedPostgresTestAdapter } from './helpers/pgTestHarness';
import type { Express } from 'express';
import type { OfflineInspectionBundle } from '@shared/contracts';
import type { PgDatabaseAdapter } from '@server/db/neonPostgres';

const memStorage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => memStorage.set(k, v),
    removeItem: (k: string) => memStorage.delete(k),
  },
  configurable: true,
});

describe('Asterion Nexus CW2 — Zero-Trust API Gateway & PostgreSQL Offline Sync Flow', () => {
  let app: Express;
  let dbAdapter: PgDatabaseAdapter;

  beforeEach(async () => {
    dbAdapter = await createIsolatedPostgresTestAdapter();
    const srv = await createAsterionServer({ dbAdapter, seed: true });
    app = srv.app;
  });

  afterEach(async () => {
    await dbAdapter.close();
  });

  it('enforces Zero-Trust JWT authentication and RBAC role boundaries across endpoints', async () => {
    const unauth = await request(app).get('/api/projects');
    expect(unauth.status).toBe(401);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'callum.macleod@asterion-nexus.io' });
    expect(loginRes.status).toBe(200);
    const feToken = loginRes.body.token as string;

    const forbiddenProc = await request(app)
      .post('/api/procedures')
      .set('Authorization', `Bearer ${feToken}`)
      .send({ title: 'Unauthorized Spec' });
    expect(forbiddenProc.status).toBe(403);

    const forbiddenDossier = await request(app)
      .get('/api/audit/dossier/proj-northsea-14mw')
      .set('Authorization', `Bearer ${feToken}`);
    expect(forbiddenDossier.status).toBe(403);
  });

  it('completes full offline bundle download, client Web Crypto seal, idempotent Postgres sync, and auditor dossier verification over HTTP', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.databaseEngine).toContain('Neon Serverless PostgreSQL');

    const feLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'callum.macleod@asterion-nexus.io' });
    const feToken = feLogin.body.token as string;

    const bundleRes = await request(app)
      .get('/api/inspections/bundle/proj-northsea-14mw')
      .set('Authorization', `Bearer ${feToken}`);
    expect(bundleRes.status).toBe(200);
    const bundle = bundleRes.body.bundle as OfflineInspectionBundle;
    expect(bundle.procedure.globalVersion).toBe('v2.4.0-HOUSTON-TORQUE');

    const offlineBatch = await sealInspectionOffline({
      project: bundle.project,
      procedure: bundle.procedure,
      engineerId: bundle.engineer.userId,
      engineerName: bundle.engineer.fullName,
      observations: bundle.procedure.steps.map((s) => ({
        stepRefNumber: s.stepNumber,
        stepTitle: s.title,
        stepKind: s.kind,
        measuredReading: s.targetValue ?? 100,
        expectedUnit: s.expectedUnit,
        checklistCompleted: true,
        notes: 'Verified offline via Web Crypto SHA-256 sealer',
      })),
      signerName: 'Alistair Sterling',
      signerRole: 'Client Commissioning Authority',
      signerOrg: 'Caledonia Offshore Wind Ventures Ltd',
      strokes: [
        [
          { x: 22, y: 80, t: 10 },
          { x: 140, y: 55, t: 85 },
        ],
      ],
      signatureImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });

    const syncRes = await request(app)
      .post('/api/sync/push')
      .set('Authorization', `Bearer ${feToken}`)
      .send(offlineBatch);
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.ack.finalSyncState).toBe('COMMITTED');
    expect(syncRes.body.ack.duplicateIgnored).toBe(false);

    const replayRes = await request(app)
      .post('/api/sync/push')
      .set('Authorization', `Bearer ${feToken}`)
      .send(offlineBatch);
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.ack.duplicateIgnored).toBe(true);

    const audLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'priya.nair@asterion-nexus.io' });
    const audToken = audLogin.body.token as string;

    const chainRes = await request(app)
      .get('/api/audit/verify-chain')
      .set('Authorization', `Bearer ${audToken}`);
    expect(chainRes.status).toBe(200);
    expect(chainRes.body.valid).toBe(true);

    const dossierRes = await request(app)
      .get('/api/audit/dossier/proj-northsea-14mw')
      .set('Authorization', `Bearer ${audToken}`);
    expect(dossierRes.status).toBe(200);
    expect(dossierRes.body.dossier.chainVerification.valid).toBe(true);
  });
});
