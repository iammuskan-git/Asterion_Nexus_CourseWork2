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

export default async function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
): Promise<void> {
  const app = await getApp();
  await new Promise<void>((resolve, reject) => {
    res.once('finish', () => resolve());
    res.once('close', () => resolve());
    res.once('error', (err) => reject(err));
    app(req, res);
  });
}
