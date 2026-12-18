import { build } from 'esbuild';
import path from 'node:path';

await build({
  entryPoints: ['src/server/app.ts'],
  outfile: 'api/_server.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  alias: {
    '@shared': path.resolve('src/shared'),
    '@server': path.resolve('src/server'),
  },
});

console.log('[bundle-api] Built api/_server.mjs for Vercel serverless runtime.');
