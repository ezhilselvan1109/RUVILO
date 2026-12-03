export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'DOMAIN_RULE_ERROR'
  | 'DATABASE_ERROR'
  | 'ENCRYPTION_KEY_ERROR'
  | 'SECURITY_ERROR'
  | 'MIGRATION_ERROR'
  | 'TENANT_ISOLATION_ERROR'
  | 'STORAGE_ERROR'
  | 'CRYPTO_PROVIDER_NOT_CONFIGURED'
  | 'BACKUP_ERROR'
  | 'RESTORE_ERROR';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly causeDetail?: string;

  constructor(code: AppErrorCode, message: string, causeDetail?: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.causeDetail = causeDetail;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('VALIDATION_ERROR', message, causeDetail);
  }
}

export class DomainRuleError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('DOMAIN_RULE_ERROR', message, causeDetail);
  }
}

export class DatabaseError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('DATABASE_ERROR', message, causeDetail);
  }
}

export class EncryptionKeyError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('ENCRYPTION_KEY_ERROR', message, causeDetail);
  }
}

export class MigrationError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('MIGRATION_ERROR', message, causeDetail);
  }
}

export class TenantIsolationError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('TENANT_ISOLATION_ERROR', message, causeDetail);
  }
}

export class StorageError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('STORAGE_ERROR', message, causeDetail);
  }
}

export class CryptoProviderNotConfiguredError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('CRYPTO_PROVIDER_NOT_CONFIGURED', message, causeDetail);
  }
}

export class BackupError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('BACKUP_ERROR', message, causeDetail);
  }
}

export class RestoreError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('RESTORE_ERROR', message, causeDetail);
  }
}

export class SecurityError extends AppError {
  constructor(message: string, causeDetail?: string) {
    super('SECURITY_ERROR', message, causeDetail);
  }
}
