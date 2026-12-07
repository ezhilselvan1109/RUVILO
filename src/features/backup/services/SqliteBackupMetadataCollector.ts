import type { SQLiteConnection } from '@database/types';
import {
  buildAttachmentZipEntryPath,
  type BackupAttachmentManifestEntry,
  type BackupRecordCounts,
} from '../domain/backupManifestPolicy';

interface CountQueryRow {
  owners: number;
  businesses: number;
  employees: number;
  attendance: number;
  payroll_periods: number;
  income_transactions: number;
  expense_transactions: number;
  salary_advances: number;
  cash_adjustments: number;
  attachments: number;
}

interface AttachmentDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  relative_path: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hex: string;
}

export class SqliteBackupMetadataCollector {
  constructor(private readonly db: SQLiteConnection) {}

  async collectMetadata(): Promise<{
    recordCounts: BackupRecordCounts;
    lastLocalMutationUtc: string | null;
    attachments: BackupAttachmentManifestEntry[];
  }> {
    const countsRow = await this.db.getFirstAsync<CountQueryRow>(`
      SELECT
        (SELECT count(*) FROM owners) AS owners,
        (SELECT count(*) FROM businesses) AS businesses,
        (SELECT count(*) FROM employees) AS employees,
        (SELECT count(*) FROM attendance) AS attendance,
        (SELECT count(*) FROM payroll_periods) AS payroll_periods,
        (SELECT count(*) FROM income_transactions) AS income_transactions,
        (SELECT count(*) FROM expense_transactions) AS expense_transactions,
        (SELECT count(*) FROM salary_advances) AS salary_advances,
        (SELECT count(*) FROM cash_adjustments) AS cash_adjustments,
        (SELECT count(*) FROM attachments) AS attachments;
    `);

    const mutationRow = await this.db.getFirstAsync<{ latest_utc: string | null }>(`
      SELECT max(ts) AS latest_utc FROM (
        SELECT max(updated_at_utc) AS ts FROM owners
        UNION ALL SELECT max(updated_at_utc) FROM businesses
        UNION ALL SELECT max(updated_at_utc) FROM employees
        UNION ALL SELECT max(updated_at_utc) FROM attendance
        UNION ALL SELECT max(updated_at_utc) FROM salary_structures
        UNION ALL SELECT max(updated_at_utc) FROM payroll_periods
        UNION ALL SELECT max(updated_at_utc) FROM payroll_items
        UNION ALL SELECT max(updated_at_utc) FROM salary_advances
        UNION ALL SELECT max(updated_at_utc) FROM income_transactions
        UNION ALL SELECT max(updated_at_utc) FROM expense_transactions
        UNION ALL SELECT max(created_at_utc) FROM payment_records
        UNION ALL SELECT max(created_at_utc) FROM cash_adjustments
        UNION ALL SELECT max(closed_at_utc) FROM closed_periods
        UNION ALL SELECT max(created_at_utc) FROM attachments
      );
    `);

    const attRows = await this.db.getAllAsync<AttachmentDbRow>(`
      SELECT id, business_id, owner_id, relative_path, mime_type, file_size_bytes, sha256_hex
      FROM attachments
      ORDER BY created_at_utc ASC;
    `);

    return {
      recordCounts: {
        owners: countsRow?.owners ?? 0,
        businesses: countsRow?.businesses ?? 0,
        employees: countsRow?.employees ?? 0,
        attendance: countsRow?.attendance ?? 0,
        payrollPeriods: countsRow?.payroll_periods ?? 0,
        incomeTransactions: countsRow?.income_transactions ?? 0,
        expenseTransactions: countsRow?.expense_transactions ?? 0,
        salaryAdvances: countsRow?.salary_advances ?? 0,
        cashAdjustments: countsRow?.cash_adjustments ?? 0,
        attachments: countsRow?.attachments ?? 0,
      },
      lastLocalMutationUtc: mutationRow?.latest_utc ?? null,
      attachments: attRows.map((row) => ({
        id: row.id,
        businessId: row.business_id,
        ownerId: row.owner_id,
        relativePath: row.relative_path,
        zipEntryPath: buildAttachmentZipEntryPath(row.relative_path),
        mimeType: row.mime_type,
        fileSizeBytes: row.file_size_bytes,
        sha256Hex: row.sha256_hex,
      })),
    };
  }
}
