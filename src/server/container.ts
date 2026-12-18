import {
  createNeonPostgresAdapter,
  initializeNeonPostgresSchema,
  type PgDatabaseAdapter,
} from './db/neonPostgres';
import { seedNeonPostgresDatabase } from './db/seed';
import { DomainEventBus } from './events/EventBus';
import { AuditLedgerComponent } from './components/AuditLedgerComponent';
import { IdentityAccessComponent } from './components/IdentityAccessComponent';
import { ProcedureRegistryComponent } from './components/ProcedureRegistryComponent';
import { SpecialistAllocationComponent } from './components/SpecialistAllocationComponent';
import { FieldInspectionComponent } from './components/FieldInspectionComponent';
import { SyncConflictResolverComponent } from './components/SyncConflictResolverComponent';
import { GovernanceAnalyticsComponent } from './components/GovernanceAnalyticsComponent';

export interface AsterionComponentContainer {
  db: PgDatabaseAdapter;
  eventBus: DomainEventBus;
  auditLedger: AuditLedgerComponent;
  identityAccess: IdentityAccessComponent;
  procedureRegistry: ProcedureRegistryComponent;
  specialistAllocation: SpecialistAllocationComponent;
  fieldInspection: FieldInspectionComponent;
  syncConflictResolver: SyncConflictResolverComponent;
  governanceAnalytics: GovernanceAnalyticsComponent;
}

/**
 * CBSE Composition Root (Neon Serverless PostgreSQL Cloud Edition):
 * Wires provided and required component interfaces via constructor DI
 * and initializes PostgreSQL schema, PL/pgSQL WORM triggers, and 5-hub seed data.
 */
export async function buildAsterionContainer(options?: {
  dbAdapter?: PgDatabaseAdapter;
  connectionString?: string;
  seed?: boolean;
}): Promise<AsterionComponentContainer> {
  const db =
    options?.dbAdapter ?? createNeonPostgresAdapter(options?.connectionString);

  await initializeNeonPostgresSchema(db);
  if (options?.seed !== false) {
    await seedNeonPostgresDatabase(db);
  }

  const eventBus = new DomainEventBus();
  const auditLedger = new AuditLedgerComponent(db, eventBus);
  const identityAccess = new IdentityAccessComponent(db, auditLedger);
  const procedureRegistry = new ProcedureRegistryComponent(db, eventBus);
  const specialistAllocation = new SpecialistAllocationComponent(
    db,
    identityAccess,
    eventBus
  );
  const fieldInspection = new FieldInspectionComponent(
    db,
    identityAccess,
    procedureRegistry,
    specialistAllocation
  );
  const syncConflictResolver = new SyncConflictResolverComponent(
    db,
    procedureRegistry,
    fieldInspection,
    auditLedger
  );
  const governanceAnalytics = new GovernanceAnalyticsComponent(db, eventBus);

  return {
    db,
    eventBus,
    auditLedger,
    identityAccess,
    procedureRegistry,
    specialistAllocation,
    fieldInspection,
    syncConflictResolver,
    governanceAnalytics,
  };
}
