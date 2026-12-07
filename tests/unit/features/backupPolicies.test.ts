import {
  assertSafeArchiveEntryPath,
  BACKUP_MANIFEST_FORMAT_VERSION,
  BACKUP_SNAPSHOT_FILENAME,
  buildAttachmentZipEntryPath,
  formatBackupArchiveFileName,
  formatPortableRecoveryKeyGroups,
  isBackupOlderThanLocal,
  normalizeRecoveryKeySecret,
  validateBackupManifest,
  validateRecoveryPassphrase,
} from '@features/backup/domain/backupManifestPolicy';
import {
  DEFAULT_BACKUP_PREFERENCES,
  evaluateAutomaticBackupEligibility,
  getCadenceIntervalMs,
  getCadenceMinimumIntervalMinutes,
  isForegroundCatchUpDue,
} from '@features/backup/domain/backupSchedulePolicy';

describe('W4-F12 Domain Policies — backupManifestPolicy & backupSchedulePolicy', () => {
  test('enforces recovery passphrase complexity and 256-bit recovery key formatting/normalization', () => {
    expect(() => validateRecoveryPassphrase('short1')).toThrow();
    expect(() => validateRecoveryPassphrase('onlylettersonly')).toThrow();
    expect(validateRecoveryPassphrase('  RuviloVault2026!  ')).toBe('RuviloVault2026!');

    const hexKey = 'ab'.repeat(32);
    const grouped = formatPortableRecoveryKeyGroups(hexKey);
    expect(grouped).toMatch(/^([0-9A-F]{8}-){7}[0-9A-F]{8}$/);
    expect(normalizeRecoveryKeySecret(grouped)).toBe(hexKey);
    expect(() => formatPortableRecoveryKeyGroups('deadbeef')).toThrow();
    expect(() => normalizeRecoveryKeySecret('short')).toThrow();
  });

  test('rejects archive path traversal attacks and validates manifests strictly', () => {
    expect(() => assertSafeArchiveEntryPath('../evil.db')).toThrow();
    expect(() => assertSafeArchiveEntryPath('/etc/passwd')).toThrow();
    expect(() => assertSafeArchiveEntryPath('C:\\temp\\db')).toThrow();
    expect(() => assertSafeArchiveEntryPath('attachments/%2e%2e/secret')).toThrow();
    expect(buildAttachmentZipEntryPath('biz-1/receipt.jpg')).toBe('attachments/biz-1/receipt.jpg');
    expect(formatBackupArchiveFileName('2026-12-07T09:15:30.123Z')).toBe(
      'ruvilo-backup-20261207T091530Z.rvbak'
    );

    const validManifest = {
      formatVersion: BACKUP_MANIFEST_FORMAT_VERSION,
      appVersion: '0.1.0',
      schemaVersion: 3,
      encryptionSchemeVersion: 2 as const,
      createdAtUtc: '2026-12-07T10:00:00.000Z',
      lastLocalMutationUtc: '2026-12-07T09:50:00.000Z',
      snapshotDbFileName: BACKUP_SNAPSHOT_FILENAME,
      snapshotDbSha256Hex: 'f'.repeat(64),
      snapshotDbSizeBytes: 8192,
      snapshotDbKeyHex: 'c'.repeat(64),
      recordCounts: {
        owners: 1,
        businesses: 2,
        employees: 5,
        attendance: 10,
        payrollPeriods: 1,
        incomeTransactions: 4,
        expenseTransactions: 3,
        salaryAdvances: 1,
        cashAdjustments: 1,
        attachments: 1,
      },
      attachments: [
        {
          id: 'att-1',
          businessId: 'biz-1',
          ownerId: 'own-1',
          relativePath: 'biz-1/r1.jpg',
          zipEntryPath: 'attachments/biz-1/r1.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 512,
          sha256Hex: 'a'.repeat(64),
        },
      ],
    };

    expect(validateBackupManifest(validManifest).schemaVersion).toBe(3);
    expect(() =>
      validateBackupManifest({
        ...validManifest,
        attachments: [{ ...validManifest.attachments[0], zipEntryPath: '../../escape.jpg' }],
      })
    ).toThrow();
  });

  test('detects OD-008 older backups accurately across boundary timestamps', () => {
    expect(isBackupOlderThanLocal('2026-12-07T10:00:00.000Z', null)).toBe(false);
    expect(
      isBackupOlderThanLocal('2026-12-07T10:00:00.000Z', '2026-12-07T10:00:00.000Z')
    ).toBe(false);
    expect(
      isBackupOlderThanLocal('2026-12-07T09:00:00.000Z', '2026-12-07T10:00:00.000Z')
    ).toBe(true);
    expect(
      isBackupOlderThanLocal('2026-12-07T11:00:00.000Z', '2026-12-07T10:00:00.000Z')
    ).toBe(false);
  });

  test('evaluates all automatic schedule and foreground catch-up eligibility branches', () => {
    expect(getCadenceIntervalMs('DAILY')).toBe(86_400_000);
    expect(getCadenceMinimumIntervalMinutes('WEEKLY')).toBe(10_080);

    const enabledPrefs = {
      ...DEFAULT_BACKUP_PREFERENCES,
      autoBackupEnabled: true,
      cadence: 'DAILY' as const,
      wifiOnly: true,
      lastSucceededBackupAtUtc: '2026-12-05T10:00:00.000Z',
      lastSucceededMutationCursorUtc: '2026-12-05T09:00:00.000Z',
    };

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: DEFAULT_BACKUP_PREFERENCES,
        driveStatus: 'CONNECTED',
        credentialsConfigured: true,
        network: { isConnected: true, isWifi: true },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'SKIP', outcome: 'IDLE' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'NEEDS_REAUTH',
        credentialsConfigured: true,
        network: { isConnected: true, isWifi: true },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'DEFER', outcome: 'NEEDS_REAUTH' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'CONNECTED',
        credentialsConfigured: false,
        network: { isConnected: true, isWifi: true },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'DEFER', outcome: 'NEEDS_CREDENTIALS' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'CONNECTED',
        credentialsConfigured: true,
        network: { isConnected: false, isWifi: false },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'DEFER', outcome: 'DEFERRED_OFFLINE' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'CONNECTED',
        credentialsConfigured: true,
        network: { isConnected: true, isWifi: false },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'DEFER', outcome: 'DEFERRED_WIFI_ONLY' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'CONNECTED',
        credentialsConfigured: true,
        network: { isConnected: true, isWifi: true },
        currentLocalMutationUtc: enabledPrefs.lastSucceededMutationCursorUtc,
        hasAnyLocalData: true,
      })
    ).toMatchObject({ action: 'SKIP', outcome: 'SKIPPED_NO_CHANGES' });

    expect(
      evaluateAutomaticBackupEligibility({
        prefs: enabledPrefs,
        driveStatus: 'CONNECTED',
        credentialsConfigured: true,
        network: { isConnected: true, isWifi: true },
        currentLocalMutationUtc: '2026-12-07T10:00:00.000Z',
        hasAnyLocalData: true,
      })
    ).toEqual({ action: 'RUN' });

    const nowMs = Date.parse('2026-12-07T10:00:00.000Z');
    expect(isForegroundCatchUpDue(enabledPrefs, nowMs, '2026-12-07T09:50:00.000Z')).toBe(true);
    expect(
      isForegroundCatchUpDue(
        enabledPrefs,
        nowMs,
        enabledPrefs.lastSucceededMutationCursorUtc
      )
    ).toBe(false);
  });
});
