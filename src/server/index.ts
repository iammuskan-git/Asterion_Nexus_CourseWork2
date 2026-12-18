import { ensureEnvFilesLoaded } from './db/loadNeonEnv';
import { createAsterionServer } from './app';

ensureEnvFilesLoaded();

const PORT = Number(process.env.PORT ?? 3001);

async function bootstrap() {
  try {
    const { app, container } = await createAsterionServer();
    const branchInfo = container.db.metadata?.branchName
      ? `branch="${container.db.metadata.branchName}" (${container.db.metadata.branchId ?? 'neon'})`
      : 'Neon PostgreSQL';
    app.listen(PORT, () => {
      console.log(
        `[Asterion Nexus CBSE Server] Connected to Neon Serverless PostgreSQL [${branchInfo}] & listening on http://localhost:${PORT}`
      );
    });
  } catch (err) {
    console.error(
      '[Asterion Nexus Startup Error]',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  }
}

void bootstrap();
