import { MIGRATION_0001_INITIAL_MVP_SCHEMA } from './0001_initial_mvp_schema';
import type { DatabaseMigration } from './types';

export const APP_MIGRATIONS: readonly DatabaseMigration[] = [
  MIGRATION_0001_INITIAL_MVP_SCHEMA,
];

export const LATEST_SCHEMA_VERSION =
  APP_MIGRATIONS[APP_MIGRATIONS.length - 1]?.version ?? 0;

export type { DatabaseMigration } from './types';
