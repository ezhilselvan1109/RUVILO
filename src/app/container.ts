import { Directory, File, Paths } from 'expo-file-system';
import { Logger } from '@core/logging/Logger';
import {
  DEFAULT_DATABASE_NAME,
  ExpoSQLiteConnection,
  generateOpenSslRandomHex32Async,
  openEncryptedExpoSQLiteConnection,
} from '@database/ExpoSQLiteClient';
import { getOrCreateDatabaseKeyHex } from '@database/KeyManager';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository, type BusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository, type OwnerRepository } from '@database/repositories/OwnerRepository';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import { QuickCryptoProvider } from '@infra/crypto/QuickCryptoProvider';
import {
  ExpoOAuthBrowserAdapter,
  defaultOAuthHttpPost,
  resolveRuntimeRedirectUri,
} from '@infra/google-drive/ExpoOAuthBrowserTransport';
import { ExpoDriveFileIo, FetchDriveHttpTransport } from '@infra/google-drive/ExpoDriveTransport';
import { GoogleDriveAppDataClient } from '@infra/google-drive/GoogleDriveAppDataClient';
import type { GoogleDriveBackupClient, GoogleOAuthSessionPort } from '@infra/google-drive/GoogleDriveClient';
import { GoogleOAuthPkceClient, resolveEnvGoogleOAuthConfig } from '@infra/google-drive/GoogleOAuthPkceClient';
import { SecureOAuthTokenStore } from '@infra/google-drive/SecureOAuthTokenStore';
import { ExpoSecureStorageService } from '@infra/security/SecureStorageService';
import { ExpoFileSystemAdapter } from '@infra/storage/ExpoFileSystemAdapter';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { SQLiteBackupHistoryRepository, type BackupHistoryRepository } from '@features/backup/repositories/BackupHistoryRepository';
import { BackupPreferencesRepository } from '@features/backup/repositories/BackupPreferencesRepository';
import {
  ExpoNetworkConnectivityAdapter,
  ExpoWorkManagerBackupScheduler,
  setRegisteredAutoBackupExecutor,
  type BackgroundSchedulerPort,
  type NetworkConnectivityPort,
} from '@features/backup/services/AndroidBackgroundBackupScheduler';
import { BackupCredentialVaultService } from '@features/backup/services/BackupCredentialVaultService';
import { ExpoBackupPipelineIoAdapter } from '@features/backup/services/ExpoBackupPipelineIoAdapter';
import { ExpoSqliteBackupSnapshotAdapter } from '@features/backup/services/ExpoSqliteBackupSnapshotAdapter';
import { SqliteBackupMetadataCollector } from '@features/backup/services/SqliteBackupMetadataCollector';
import { ExecuteDriveRestoreUseCase } from '@features/restore/use-cases/ExecuteDriveRestoreUseCase';
import { useSessionStore } from '@core/session/SessionStore';
import { BackupCoordinator } from '@features/backup/use-cases/BackupCoordinator';
import {
  BackupPreferencesAndHistoryUseCase,
  ConfigureRecoveryCredentialsUseCase,
  RunManualBackupUseCase,
} from '@features/backup/use-cases/BackupManagementUseCases';
import { RunBackupPipeline } from '@features/backup/use-cases/RunBackupPipeline';
import { SQLiteCategoryRepository, type CategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import {
  SQLiteAttendanceRepository,
  type AttendanceRepository,
} from '@features/attendance/repositories/AttendanceRepository';
import { AttendanceUseCases } from '@features/attendance/use-cases/AttendanceUseCases';
import {
  SQLiteDashboardSummaryQueryRepository,
  type DashboardSummaryQueryRepository,
} from '@features/dashboard/repositories/DashboardSummaryQueryRepository';
import { GetDashboardSnapshotUseCase } from '@features/dashboard/use-cases/GetDashboardSnapshotUseCase';
import { GetWorkspaceSummaryUseCase } from '@features/dashboard/use-cases/GetWorkspaceSummaryUseCase';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import {
  SQLiteSalaryStructureRepository,
  type SalaryStructureRepository,
} from '@features/salary/repositories/SalaryStructureRepository';
import {
  SQLiteSalaryTemplateRepository,
  type SalaryTemplateRepository,
} from '@features/salary/repositories/SalaryTemplateRepository';
import { SalaryTemplateUseCases } from '@features/salary/use-cases/SalaryTemplateUseCases';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import {
  SQLiteIncomeRepository,
  type IncomeRepository,
} from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import {
  SQLiteClosedPeriodRepository,
  type ClosedPeriodRepository,
} from '@features/expenses/repositories/ClosedPeriodRepository';
import {
  SQLiteExpenseRepository,
  type ExpenseRepository,
} from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
import { PeriodClosingUseCases } from '@features/expenses/use-cases/PeriodClosingUseCases';
import {
  SQLiteCashRepository,
  type CashRepository,
} from '@features/cash/repositories/CashRepository';
import { CashUseCases } from '@features/cash/use-cases/CashUseCases';
import {
  SQLiteAdvanceRepository,
  type AdvanceRepository,
} from '@features/advances/repositories/AdvanceRepository';
import { AdvanceUseCases } from '@features/advances/use-cases/AdvanceUseCases';
import {
  SQLitePayrollRepository,
  type PayrollRepository,
} from '@features/payroll/repositories/PayrollRepository';
import { PayrollUseCases } from '@features/payroll/use-cases/PayrollUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import {
  SQLiteConsolidatedReportRepository,
  type ConsolidatedReportRepository,
} from '@features/reports/repositories/ConsolidatedReportRepository';
import {
  SQLiteReportQueryRepository,
  type ReportQueryRepository,
} from '@features/reports/repositories/ReportQueryRepository';
import { LocalReportExporterAdapter } from '@features/reports/services/LocalReportExporterAdapter';
import type { ReportFileExporterPort } from '@features/reports/services/ReportFileExporterPort';
import { ExportReportUseCase } from '@features/reports/use-cases/ExportReportUseCase';
import { GenerateBusinessReportUseCase } from '@features/reports/use-cases/GenerateBusinessReportUseCase';
import { GenerateConsolidatedOwnerReportUseCase } from '@features/reports/use-cases/GenerateConsolidatedOwnerReportUseCase';
import { RestoreCoordinator } from '@features/restore/use-cases/RestoreCoordinator';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import { SecurityAndSettingsUseCases } from '@features/settings/use-cases/SecurityAndSettingsUseCases';
import { ExpoBiometricAuthService } from '@infra/security/BiometricAuthService';

export interface AppContainer {
  readonly connection: ExpoSQLiteConnection;
  readonly sqlCipherVersion: string;
  readonly schemaVersion: number;
  readonly txManager: TransactionManager;
  readonly ownerRepo: OwnerRepository;
  readonly businessRepo: BusinessRepository;
  readonly categoryRepo: CategoryRepository;
  readonly employeeRepo: SQLiteEmployeeRepository;
  readonly attendanceRepo: AttendanceRepository;
  readonly salaryRepo: SalaryStructureRepository;
  readonly salaryTemplateRepo: SalaryTemplateRepository;
  readonly incomeRepo: IncomeRepository;
  readonly expenseRepo: ExpenseRepository;
  readonly closedPeriodRepo: ClosedPeriodRepository;
  readonly cashRepo: CashRepository;
  readonly advanceRepo: AdvanceRepository;
  readonly payrollRepo: PayrollRepository;
  readonly dashboardSummaryRepo: DashboardSummaryQueryRepository;
  readonly reportQueryRepo: ReportQueryRepository;
  readonly consolidatedReportRepo: ConsolidatedReportRepository;
  readonly reportExporter: ReportFileExporterPort;
  readonly settingsRepo: ApplicationSettingsRepository;
  readonly backupHistoryRepo: BackupHistoryRepository;
  readonly backupPrefsRepo: BackupPreferencesRepository;
  readonly cryptoProvider: NativeCryptoProvider;
  readonly googleOAuth: GoogleOAuthSessionPort;
  readonly googleDriveClient: GoogleDriveBackupClient;
  readonly backupVault: BackupCredentialVaultService;
  readonly backupScheduler: BackgroundSchedulerPort;
  readonly networkConnectivity: NetworkConnectivityPort;
  readonly configureRecoveryCredentials: ConfigureRecoveryCredentialsUseCase;
  readonly runManualBackup: RunManualBackupUseCase;
  readonly backupManagement: BackupPreferencesAndHistoryUseCase;
  readonly ownerUseCases: OwnerUseCases;
  readonly businessUseCases: BusinessUseCases;
  readonly employeeUseCases: EmployeeUseCases;
  readonly attendanceUseCases: AttendanceUseCases;
  readonly salaryUseCases: SalaryUseCases;
  readonly salaryTemplateUseCases: SalaryTemplateUseCases;
  readonly incomeUseCases: IncomeUseCases;
  readonly expenseUseCases: ExpenseUseCases;
  readonly periodClosingUseCases: PeriodClosingUseCases;
  readonly cashUseCases: CashUseCases;
  readonly advanceUseCases: AdvanceUseCases;
  readonly payrollUseCases: PayrollUseCases;
  readonly securityUseCases: SecurityAndSettingsUseCases;
  readonly getDashboardSnapshot: GetDashboardSnapshotUseCase;
  readonly getWorkspaceSummary: GetWorkspaceSummaryUseCase;
  readonly generateBusinessReport: GenerateBusinessReportUseCase;
  readonly generateConsolidatedOwnerReport: GenerateConsolidatedOwnerReportUseCase;
  readonly exportReport: ExportReportUseCase;
  readonly backupCoordinator: BackupCoordinator;
  readonly restoreCoordinator: RestoreCoordinator;
  readonly executeDriveRestore: ExecuteDriveRestoreUseCase;
  readonly rolledBackOnStartup: boolean;
  dispose(): Promise<void>;
}

let activeContainer: AppContainer | null = null;

export function getAppContainer(): AppContainer {
  if (!activeContainer) {
    throw new Error('AppContainer has not been initialized yet.');
  }
  return activeContainer;
}

export async function reinitializeAppContainer(): Promise<AppContainer> {
  if (activeContainer) {
    await activeContainer.dispose().catch(() => {
      activeContainer = null;
    });
  }
  const fresh = await initializeAppContainer();
  const prefs = await fresh.securityUseCases.loadPreferences();
  const pinEnabled = await fresh.securityUseCases.isAppLockEnabled();
  const owners = await fresh.ownerRepo.listActiveOwners();
  const store = useSessionStore.getState();
  store.resetSessionState();
  store.setDatabaseReady(fresh.schemaVersion, fresh.sqlCipherVersion);
  store.setLocked(pinEnabled);
  if (owners.length > 0) {
    const primaryOwner = owners[0];
    store.setActiveOwner(primaryOwner.id, primaryOwner.displayName);
    const businesses = await fresh.businessRepo.listActiveByOwner(primaryOwner.id);
    if (businesses.length > 0) {
      store.setActiveBusiness(
        businesses[0].id,
        businesses[0].name,
        businesses[0].currencyCode
      );
    }
  }
  Logger.info('AppBootstrap', 'AppContainer reinitialized post-restore.', {
    owners: owners.length,
    schemaVersion: fresh.schemaVersion,
    theme: prefs.themeMode,
  });
  return fresh;
}

export async function inspectRecoveryBootDiagnostics(): Promise<{
  hasPendingRestoreMarker: boolean;
  safetyCopyExists: boolean;
  safetyDirPath: string | null;
  startedAtUtc: string | null;
  targetArchiveName: string | null;
}> {
  const fs = new ExpoFileSystemAdapter();
  const markerUri = new File(Paths.document, 'restore_state.json').uri;
  const store = new RestoreStateStore(fs, markerUri);
  try {
    const marker = await store.readMarker();
    if (!marker) {
      return {
        hasPendingRestoreMarker: false,
        safetyCopyExists: false,
        safetyDirPath: null,
        startedAtUtc: null,
        targetArchiveName: null,
      };
    }
    const safetyCopyExists = await fs.exists(marker.safetyDbPath);
    return {
      hasPendingRestoreMarker: true,
      safetyCopyExists,
      safetyDirPath: marker.safetyDirPath ?? marker.safetyDbPath,
      startedAtUtc: marker.startedAtUtc,
      targetArchiveName: marker.targetArchiveName,
    };
  } catch {
    return {
      hasPendingRestoreMarker: false,
      safetyCopyExists: false,
      safetyDirPath: null,
      startedAtUtc: null,
      targetArchiveName: null,
    };
  }
}

export async function initializeAppContainer(): Promise<AppContainer> {
  if (activeContainer) {
    return activeContainer;
  }

  const fs = new ExpoFileSystemAdapter();
  const cryptoProvider = QuickCryptoProvider.createDefault();
  const safetyDirUri = new Directory(Paths.document, 'ruvilo_safety').uri;
  await fs.ensureDirectory(safetyDirUri);
  const markerUri = new File(Paths.document, 'restore_state.json').uri;
  const restoreStateStore = new RestoreStateStore(fs, markerUri, cryptoProvider);

  // ARCH-FIX-001 §G: Recover interrupted atomic restore before opening repositories.
  const recoveryStatus = await restoreStateStore.recoverInterruptedRestoreIfNeeded();
  const rolledBackOnStartup = recoveryStatus === 'ROLLED_BACK';
  if (rolledBackOnStartup) {
    Logger.warn('AppBootstrap', 'Recovered interrupted restore from verified safety copy.');
  }

  const keyStore = new ExpoSecureStorageService();
  const { keyHex, newlyProvisioned } = await getOrCreateDatabaseKeyHex(
    keyStore,
    generateOpenSslRandomHex32Async
  );
  Logger.info('AppBootstrap', `Database key ready (newlyProvisioned=${newlyProvisioned}).`);

  const { connection, sqlCipherVersion } = await openEncryptedExpoSQLiteConnection(
    DEFAULT_DATABASE_NAME,
    keyHex
  );
  Logger.info('AppBootstrap', `SQLCipher active: ${sqlCipherVersion}`);

  const txManager = new TransactionManager(connection);
  const migrationRunner = new MigrationRunner(connection, txManager, APP_MIGRATIONS, {
    async createPreMigrationBackup(currentVersion) {
      const targetUri = new File(Paths.cache, `ruvilo_pre_migration_v${currentVersion}.db.bak`).uri;
      await fs.deleteFileIfExists(targetUri);
      await connection.exportConsistentSnapshotAsync(targetUri);
      return targetUri;
    },
    async cleanupPreMigrationBackup(backupPath) {
      await fs.deleteFileIfExists(backupPath);
    },
  });

  const schemaVersion = await migrationRunner.runPendingMigrations();

  Logger.info('AppBootstrap', `Crypto provider ready: ${cryptoProvider.providerName}`);

  const random16 = () => cryptoProvider.randomBytes(16);

  const ownerRepo = new SQLiteOwnerRepository(connection, txManager);
  const businessRepo = new SQLiteBusinessRepository(connection, txManager, random16);
  const categoryRepo = new SQLiteCategoryRepository(connection, txManager);
  const employeeRepo = new SQLiteEmployeeRepository(connection, txManager);
  const attendanceRepo = new SQLiteAttendanceRepository(connection, txManager);
  const salaryRepo = new SQLiteSalaryStructureRepository(connection, txManager);
  const salaryTemplateRepo = new SQLiteSalaryTemplateRepository(connection, txManager);
  const incomeRepo = new SQLiteIncomeRepository(connection, txManager);
  const expenseRepo = new SQLiteExpenseRepository(connection, txManager);
  const closedPeriodRepo = new SQLiteClosedPeriodRepository(connection, txManager);
  const cashRepo = new SQLiteCashRepository(connection, txManager);
  const advanceRepo = new SQLiteAdvanceRepository(connection, txManager);
  const payrollRepo = new SQLitePayrollRepository(connection, txManager, advanceRepo);
  const dashboardSummaryRepo = new SQLiteDashboardSummaryQueryRepository(connection);
  const reportQueryRepo = new SQLiteReportQueryRepository(connection);
  const consolidatedReportRepo = new SQLiteConsolidatedReportRepository(connection);
  const reportExporter = new LocalReportExporterAdapter(Paths.cache.uri);
  void reportExporter.cleanupStaleReportExports().catch(() => 0);
  const attachmentStorage = new LocalAttachmentStorageService(
    Paths.document.uri,
    fs,
    cryptoProvider,
    async (uri) => new File(uri).bytes()
  ).withByteWriter(async (targetUri, bytes) => {
    const targetFile = new File(targetUri);
    targetFile.create({ intermediates: true, overwrite: true });
    targetFile.write(bytes);
  });
  const settingsRepo = new ApplicationSettingsRepository(connection, txManager);
  const backupHistoryRepo = new SQLiteBackupHistoryRepository(connection, txManager);
  await backupHistoryRepo.markStaleInProgressAsFailed().catch(() => 0);
  const backupPrefsRepo = new BackupPreferencesRepository(settingsRepo);
  const oauthEnv = resolveEnvGoogleOAuthConfig();
  const oauthTokenStore = new SecureOAuthTokenStore(keyStore);
  const googleOAuth = new GoogleOAuthPkceClient(
    oauthTokenStore,
    cryptoProvider,
    new ExpoOAuthBrowserAdapter(),
    defaultOAuthHttpPost,
    {
      clientId: oauthEnv.clientId,
      redirectUri: resolveRuntimeRedirectUri(),
    }
  );
  const googleDriveClient = new GoogleDriveAppDataClient(
    googleOAuth,
    new FetchDriveHttpTransport(),
    new ExpoDriveFileIo()
  );
  const backupVault = new BackupCredentialVaultService(keyStore, cryptoProvider);
  const backupScheduler = new ExpoWorkManagerBackupScheduler();
  const networkConnectivity = new ExpoNetworkConnectivityAdapter();
  const snapshotAdapter = new ExpoSqliteBackupSnapshotAdapter(
    () => connection,
    async () => (await getOrCreateDatabaseKeyHex(keyStore, generateOpenSslRandomHex32Async)).keyHex,
    cryptoProvider,
    fs,
    Paths.document.uri
  );
  const metadataCollector = new SqliteBackupMetadataCollector(connection);
  const backupPipelineIo = new ExpoBackupPipelineIoAdapter();
  const backupStagingDir = new Directory(Paths.cache, 'ruvilo_backup_staging').uri;
  const runBackupPipeline = new RunBackupPipeline(
    cryptoProvider,
    fs,
    backupPipelineIo,
    snapshotAdapter,
    metadataCollector,
    attachmentStorage,
    backupHistoryRepo,
    googleOAuth,
    googleDriveClient,
    backupStagingDir
  );
  const configureRecoveryCredentials = new ConfigureRecoveryCredentialsUseCase(backupVault);
  const runManualBackup = new RunManualBackupUseCase(
    backupVault,
    googleOAuth,
    networkConnectivity,
    backupPrefsRepo,
    runBackupPipeline
  );
  const backupManagement = new BackupPreferencesAndHistoryUseCase(
    backupPrefsRepo,
    backupHistoryRepo,
    backupVault,
    googleOAuth,
    backupScheduler,
    networkConnectivity,
    metadataCollector,
    runBackupPipeline,
    runManualBackup
  );
  setRegisteredAutoBackupExecutor(async () => {
    const res = await backupManagement.runAutomaticBackupCheck('BACKGROUND_WORKER');
    if (res.outcome === 'SUCCEEDED' || res.outcome === 'SKIPPED_NO_CHANGES') return 'SUCCEEDED';
    if (
      res.outcome === 'DEFERRED_OFFLINE' ||
      res.outcome === 'DEFERRED_WIFI_ONLY' ||
      res.outcome === 'DEFERRED_OS' ||
      res.outcome === 'NEEDS_REAUTH' ||
      res.outcome === 'NEEDS_CREDENTIALS' ||
      res.outcome === 'IDLE'
    ) {
      return 'DEFERRED';
    }
    return 'FAILED';
  });
  const biometricService = new ExpoBiometricAuthService();

  const securityUseCases = new SecurityAndSettingsUseCases(
    keyStore,
    cryptoProvider,
    biometricService,
    settingsRepo,
    categoryRepo,
    connection,
    txManager
  );

  const ownerUseCases = new OwnerUseCases(
    ownerRepo,
    businessRepo,
    { isAppLockActive: () => securityUseCases.isAppLockEnabled() },
    random16
  );

  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const attendanceUseCases = new AttendanceUseCases(attendanceRepo, random16);
  const salaryUseCases = new SalaryUseCases(salaryRepo, random16);
  const salaryTemplateUseCases = new SalaryTemplateUseCases(salaryTemplateRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const expenseUseCases = new ExpenseUseCases(expenseRepo, categoryRepo, attachmentStorage, random16);
  const periodClosingUseCases = new PeriodClosingUseCases(closedPeriodRepo, random16);
  const cashUseCases = new CashUseCases(cashRepo, random16);
  const advanceUseCases = new AdvanceUseCases(advanceRepo, random16);
  const payrollUseCases = new PayrollUseCases(payrollRepo, random16);

  const restoreStagingDir = new Directory(Paths.cache, 'ruvilo_restore_staging').uri;
  const executeDriveRestore = new ExecuteDriveRestoreUseCase(
    cryptoProvider,
    fs,
    backupPipelineIo,
    googleOAuth,
    googleDriveClient,
    snapshotAdapter,
    restoreStateStore,
    {
      async getLocalMutationTimestamp() {
        const meta = await metadataCollector.collectMetadata();
        return meta.lastLocalMutationUtc;
      },
      async exportLiveSafetyCopy(safetyDbPath) {
        await connection.exportConsistentSnapshotAsync(safetyDbPath);
      },
      async closeLiveDatabase() {
        setRegisteredAutoBackupExecutor(null);
        await connection.closeAsync();
        activeContainer = null;
      },
      async openRestoredDatabase() {
        const dbKey = (
          await getOrCreateDatabaseKeyHex(keyStore, generateOpenSslRandomHex32Async)
        ).keyHex;
        const reopened = await openEncryptedExpoSQLiteConnection(DEFAULT_DATABASE_NAME, dbKey);
        return reopened.connection;
      },
      async reloadApplicationSession() {
        await reinitializeAppContainer();
      },
    },
    restoreStagingDir,
    safetyDirUri
  );

  activeContainer = {
    connection,
    sqlCipherVersion,
    schemaVersion,
    txManager,
    ownerRepo,
    businessRepo,
    categoryRepo,
    employeeRepo,
    attendanceRepo,
    salaryRepo,
    salaryTemplateRepo,
    incomeRepo,
    expenseRepo,
    closedPeriodRepo,
    cashRepo,
    advanceRepo,
    payrollRepo,
    dashboardSummaryRepo,
    reportQueryRepo,
    consolidatedReportRepo,
    reportExporter,
    settingsRepo,
    backupHistoryRepo,
    backupPrefsRepo,
    cryptoProvider,
    googleOAuth,
    googleDriveClient,
    backupVault,
    backupScheduler,
    networkConnectivity,
    configureRecoveryCredentials,
    runManualBackup,
    backupManagement,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    attendanceUseCases,
    salaryUseCases,
    salaryTemplateUseCases,
    incomeUseCases,
    expenseUseCases,
    periodClosingUseCases,
    cashUseCases,
    advanceUseCases,
    payrollUseCases,
    securityUseCases,
    getDashboardSnapshot: new GetDashboardSnapshotUseCase(dashboardSummaryRepo),
    getWorkspaceSummary: new GetWorkspaceSummaryUseCase(ownerRepo, businessRepo, random16),
    generateBusinessReport: new GenerateBusinessReportUseCase(reportQueryRepo),
    generateConsolidatedOwnerReport: new GenerateConsolidatedOwnerReportUseCase(
      consolidatedReportRepo
    ),
    exportReport: new ExportReportUseCase(reportExporter),
    backupCoordinator: new BackupCoordinator(
      cryptoProvider,
      backupHistoryRepo,
      googleOAuth,
      googleDriveClient
    ),
    restoreCoordinator: new RestoreCoordinator(cryptoProvider, fs, restoreStateStore),
    executeDriveRestore,
    rolledBackOnStartup,
    async dispose() {
      setRegisteredAutoBackupExecutor(null);
      await connection.closeAsync();
      activeContainer = null;
    },
  };

  Logger.info('AppBootstrap', 'AppContainer DI ready', {
    schemaVersion,
    dashboardSummaryRepoRegistered: Boolean(activeContainer.dashboardSummaryRepo),
    getDashboardSnapshotRegistered: Boolean(activeContainer.getDashboardSnapshot),
    reportQueryRepoRegistered: Boolean(activeContainer.reportQueryRepo),
    consolidatedReportRepoRegistered: Boolean(activeContainer.consolidatedReportRepo),
    exportReportRegistered: Boolean(activeContainer.exportReport),
  });

  return activeContainer;
}
