import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { createAsterionServer } from './_server.mjs';

let appPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (!appPromise) {
    const pending = createAsterionServer()
      .then(({ app }) => app)
      .catch((err: unknown) => {
        appPromise = null;
        throw err;
      });
    appPromise = pending;
    return pending;
  }
  return appPromise;
}

function normalizeVercelRewriteUrl(req: IncomingMessage & { url?: string }): void {
  const rawUrl = req.url ?? '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  if (parsed.pathname === '/api/index' && parsed.searchParams.has('__route')) {
    const route = parsed.searchParams.get('__route') ?? '';
    parsed.searchParams.delete('__route');
    const qs = parsed.searchParams.toString();
    const normalizedPath = route ? `/api/${route.replace(/^\/+/, '')}` : '/api';
    req.url = qs ? `${normalizedPath}?${qs}` : normalizedPath;
  }
}

export default async function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
): Promise<void> {
  normalizeVercelRewriteUrl(req);
  const app = await getApp();
  await new Promise<void>((resolve, reject) => {
    res.once('finish', () => resolve());
    res.once('close', () => resolve());
    res.once('error', (err) => reject(err));
    app(req, res);
  });
}
