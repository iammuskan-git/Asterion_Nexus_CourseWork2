import express, {
  type Express,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import {
  buildAsterionContainer,
  type AsterionComponentContainer,
} from './container';
import { createApiGatewayRouter } from './gateway/apiRouter';
import type { PgDatabaseAdapter } from './db/neonPostgres';

export async function createAsterionServer(options?: {
  dbAdapter?: PgDatabaseAdapter;
  connectionString?: string;
  seed?: boolean;
}): Promise<{ app: Express; container: AsterionComponentContainer }> {
  const container = await buildAsterionContainer(options);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // Security headers aligned with NFR-03
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
    next();
  });

  app.use('/api', createApiGatewayRouter(container));

  // Structured JSON error handler for async Express 5 routes & Neon PostgreSQL transient errors
  app.use(
    (err: unknown, req: Request, res: Response, next: NextFunction): void => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unexpected server error';
      res.status(500).json({
        error: 'INTERNAL_SERVER_ERROR',
        message,
      });
    }
  );

  // In production build mode, serve the compiled PWA static bundle from dist/client
  const clientDistPath = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  return { app, container };
}
