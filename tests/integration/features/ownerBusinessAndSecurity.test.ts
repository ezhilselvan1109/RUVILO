import crypto from 'node:crypto';
import {
  DomainRuleError,
  SecurityError,
  TenantIsolationError,
} from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import type { SecureKeyStorePort } from '@database/types';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import { SecurityAndSettingsUseCases } from '@features/settings/use-cases/SecurityAndSettingsUseCases';
import {
  QuickCryptoProvider,
  type QuickCryptoBackend,
} from '@infra/crypto/QuickCryptoProvider';
import type { BiometricAuthPort } from '@infra/security/BiometricAuthService';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const openSslBackend: QuickCryptoBackend = {
  randomBytes: (size) => new Uint8Array(crypto.randomBytes(size)),
  pbkdf2: (pw, salt, iter, keyLen, digest, cb) =>
    crypto.pbkdf2(pw, salt, iter, keyLen, digest, (err, dk) =>
      cb(err, dk ? new Uint8Array(dk) : undefined)
    ),
  createHash: (alg) => {
    const h = crypto.createHash(alg);
    return {
      update: (d) => h.update(d),
      digest: () => new Uint8Array(h.digest()),
    };
  },
  createCipheriv: (alg, key, iv) => {
    const c = crypto.createCipheriv(alg as crypto.CipherGCMTypes, key, iv);
    return {
      setAAD: (aad) => c.setAAD(aad),
      update: (d) => new Uint8Array(c.update(d)),
      final: () => new Uint8Array(c.final()),
      getAuthTag: () => new Uint8Array(c.getAuthTag()),
    };
  },
  createDecipheriv: (alg, key, iv) => {
    const d = crypto.createDecipheriv(alg as crypto.CipherGCMTypes, key, iv);
    return {
      setAAD: (aad) => d.setAAD(aad),
      setAuthTag: (tag) => d.setAuthTag(tag),
      update: (data) => new Uint8Array(d.update(data)),
      final: () => new Uint8Array(d.final()),
    };
  },
};

function createMemorySecureStore(): SecureKeyStorePort & { dump(): Map<string, string> } {
  const map = new Map<string, string>();
  return {
    async getItemAsync(key) {
      return map.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      map.set(key, value);
    },
    async deleteItemAsync(key) {
      map.delete(key);
    },
    dump() {
      return map;
    },
  };
}

describe('Wave 1 Integration: Owner/Business Isolation, OD-001, Categories, PIN, Lockout & Biometrics', () => {
  let db: NodeSQLiteConnection;
  let txManager: TransactionManager;
  let ownerRepo: SQLiteOwnerRepository;
  let businessRepo: SQLiteBusinessRepository;
  let categoryRepo: SQLiteCategoryRepository;
  let settingsRepo: ApplicationSettingsRepository;
  let secureStore: ReturnType<typeof createMemorySecureStore>;
  let biometricAvailable: boolean;
  let biometricSucceeds: boolean;
  let mockNowMs: number;
  let ownerUseCases: OwnerUseCases;
  let businessUseCases: BusinessUseCases;
  let securityUseCases: SecurityAndSettingsUseCases;

  beforeEach(async () => {
    useSessionStore.getState().resetSessionState();
    mockNowMs = 1_700_000_000_000;
    biometricAvailable = true;
    biometricSucceeds = true;

    db = new NodeSQLiteConnection(':memory:');
    txManager = new TransactionManager(db);
    const runner = new MigrationRunner(db, txManager, APP_MIGRATIONS);
    await runner.runPendingMigrations();

    const cryptoProvider = new QuickCryptoProvider(openSslBackend);
    const rand16 = () => cryptoProvider.randomBytes(16);

    ownerRepo = new SQLiteOwnerRepository(db, txManager);
    businessRepo = new SQLiteBusinessRepository(db, txManager, rand16);
    categoryRepo = new SQLiteCategoryRepository(db, txManager);
    settingsRepo = new ApplicationSettingsRepository(db, txManager);
    secureStore = createMemorySecureStore();

    const mockBiometric: BiometricAuthPort = {
      async getCapability() {
        return {
          hasHardware: biometricAvailable,
          isEnrolled: biometricAvailable,
          available: biometricAvailable,
        };
      },
      async authenticate() {
        if (biometricSucceeds && biometricAvailable) {
          return { success: true };
        }
        return { success: false, reason: 'User cancelled biometric prompt.' };
      },
    };

    securityUseCases = new SecurityAndSettingsUseCases(
      secureStore,
      cryptoProvider,
      mockBiometric,
      settingsRepo,
      categoryRepo,
      db,
      txManager,
      () => mockNowMs
    );

    ownerUseCases = new OwnerUseCases(
      ownerRepo,
      businessRepo,
      { isAppLockActive: () => securityUseCases.isAppLockEnabled() },
      rand16
    );
    businessUseCases = new BusinessUseCases(businessRepo, rand16);
  });

  afterEach(async () => {
    useSessionStore.getState().resetSessionState();
    await db.closeAsync();
  });

  it('enforces multi-owner CRUD, strict cross-owner isolation, and session reset on owner switch', async () => {
    expect(() => SessionGuard.requireOwnerId()).toThrow(TenantIsolationError);

    const ownerA = await ownerUseCases.createOwner({ displayName: 'Arjun Sharma', phone: '9876500001' });
    const bizA1 = await businessUseCases.createBusiness({
      name: 'Arjun Mart',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
    });

    const ownerB = await ownerUseCases.createOwner({ displayName: 'Meera Krishnan' });
    expect(useSessionStore.getState().activeOwnerId).toBe(ownerB.id);
    // Switching / creating active owner clears prior owner's activeBusinessId
    expect(useSessionStore.getState().activeBusinessId).toBeNull();

    // Owner B cannot list or inspect Owner A's business
    const ownerBBusinesses = await businessUseCases.listBusinesses(true);
    expect(ownerBBusinesses).toHaveLength(0);
    await expect(businessUseCases.getBusinessForActiveOwner(bizA1.id)).rejects.toThrow(DomainRuleError);
    await expect(businessUseCases.switchActiveBusiness(bizA1.id)).rejects.toThrow(DomainRuleError);

    // Edit Owner B without affecting Owner A
    await ownerUseCases.updateActiveOwner({ displayName: 'Meera Nair', email: 'meera@example.com' });
    expect(useSessionStore.getState().activeOwnerName).toBe('Meera Nair');
    const reloadedA = await ownerRepo.findById(ownerA.id);
    expect(reloadedA?.displayName).toBe('Arjun Sharma');

    // Switch back to Owner A selects Owner A's active business cleanly
    const switched = await ownerUseCases.switchActiveOwner(ownerA.id);
    expect(switched.status).toBe('SWITCHED');
    expect(useSessionStore.getState().activeOwnerId).toBe(ownerA.id);
    expect(useSessionStore.getState().activeBusinessId).toBe(bizA1.id);
  });

  it('seeds default categories, protects SALARY_PAYMENTS, and enforces OD-001 archive vs empty delete', async () => {
    await ownerUseCases.createOwner({ displayName: 'Arjun Sharma' });
    const emptyBiz = await businessUseCases.createBusiness({
      name: 'Temp Empty Shop',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
    });

    const incCats = await securityUseCases.listBusinessCategories('INCOME');
    const expCats = await securityUseCases.listBusinessCategories('EXPENSE');
    expect(incCats.length).toBeGreaterThanOrEqual(4);
    const salaryCat = expCats.find((c) => c.systemCode === 'SALARY_PAYMENTS');
    expect(salaryCat).toBeDefined();

    // Protected Salary Payments category cannot be deactivated or renamed
    await expect(
      securityUseCases.toggleCategoryStatus('EXPENSE', salaryCat!.id, 'INACTIVE')
    ).rejects.toThrow(DomainRuleError);
    await expect(
      securityUseCases.renameCustomCategory('EXPENSE', salaryCat!.id, 'Wages')
    ).rejects.toThrow(DomainRuleError);

    // Custom category creation & toggle works scoped to active business
    const custom = await securityUseCases.createCustomCategory('EXPENSE', 'Tea & Snacks');
    await securityUseCases.toggleCategoryStatus('EXPENSE', custom.id, 'INACTIVE');
    const activeExpOnly = await securityUseCases.listBusinessCategories('EXPENSE', false);
    expect(activeExpOnly.some((c) => c.id === custom.id)).toBe(false);

    // Empty business deletes cleanly (including seeded categories)
    await businessUseCases.deleteEmptyBusiness(emptyBiz.id);
    expect(useSessionStore.getState().activeBusinessId).toBeNull();

    // Business with historical employee record blocks hard delete & currency mutation (OD-001/OD-010)
    const activeBiz = await businessUseCases.createBusiness({
      name: 'Arjun Hardware',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
    });
    await db.runAsync(
      `INSERT INTO employees (
         id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc
       ) VALUES (?, ?, ?, 'EMP01', 'Ramesh Kumar', '2026-12-01', 'ACTIVE', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');`,
      ['emp-1', activeBiz.id, activeBiz.ownerId]
    );

    const history = await businessUseCases.inspectHistory(activeBiz.id);
    expect(history.hasHistory).toBe(true);
    expect(history.totalChildRecords).toBe(1);

    await expect(businessUseCases.deleteEmptyBusiness(activeBiz.id)).rejects.toThrow(DomainRuleError);
    await expect(
      businessUseCases.updateBusiness({
        businessId: activeBiz.id,
        name: 'Arjun Hardware',
        businessType: 'Retail Shop',
        currencyCode: 'USD',
      })
    ).rejects.toThrow(DomainRuleError);

    // Archive preserves employee records while hiding from active selection
    await businessUseCases.archiveBusiness(activeBiz.id);
    expect(useSessionStore.getState().activeBusinessId).toBeNull();
    const activeOnly = await businessUseCases.listBusinesses(false);
    expect(activeOnly).toHaveLength(0);
    const withArchived = await businessUseCases.listBusinesses(true);
    expect(withArchived[0].status).toBe('ARCHIVED');
    await expect(businessUseCases.switchActiveBusiness(activeBiz.id)).rejects.toThrow(DomainRuleError);
  });

  it('implements salted PBKDF2 App PIN setup, verify, exponential lockout, owner-switch gate, and biometrics', async () => {
    const ownerA = await ownerUseCases.createOwner({ displayName: 'Owner One' });
    const ownerB = await ownerUseCases.createOwner({ displayName: 'Owner Two' });

    // Biometrics cannot enable prior to setting PIN (`OD-009`)
    await expect(
      securityUseCases.updateSecurityPreferences({ biometricEnabled: true })
    ).rejects.toThrow();

    // Application settings rejects secret key names (`security-architecture.md`)
    await expect(settingsRepo.setSettingJson('pin_hash_leak', '1234')).rejects.toThrow(SecurityError);

    // Setup PIN 246810 -> stored hashed in SecureStore only (SQLite owners.pin_hash stays NULL)
    await securityUseCases.setupOrChangePin('246810');
    expect(await securityUseCases.isAppLockEnabled()).toBe(true);
    const dbRow = await db.getFirstAsync<{ pin_hash: string | null }>(
      `SELECT pin_hash FROM owners WHERE id = ?;`,
      [ownerA.id]
    );
    expect(dbRow?.pin_hash).toBeNull();
    const storedJson = secureStore.dump().get('ruvilo.app_pin.hash.v1');
    expect(storedJson).toBeDefined();
    expect(storedJson).not.toContain('246810');

    // Switching owners prompts for PIN when lock enabled (`FR-OWNER-003`)
    const switchAttempt = await ownerUseCases.switchActiveOwner(ownerA.id);
    expect(switchAttempt.status).toBe('PIN_REQUIRED');

    // 4 wrong attempts succeed? No, stay unlocked from lockout until 5th failure
    for (let i = 1; i <= 4; i++) {
      const res = await securityUseCases.verifyPin('9999');
      expect(res.valid).toBe(false);
      expect(res.consecutiveFailures).toBe(i);
      expect(res.remainingLockoutMs).toBe(0);
    }

    // 5th consecutive wrong attempt triggers 30s lockout
    const fail5 = await securityUseCases.verifyPin('9999');
    expect(fail5.valid).toBe(false);
    expect(fail5.remainingLockoutMs).toBe(30_000);

    // Correct PIN rejected while still inside 30s lockout window
    const duringLockout = await securityUseCases.verifyPin('246810');
    expect(duringLockout.valid).toBe(false);
    expect(duringLockout.remainingLockoutMs).toBe(30_000);

    // Advance clock 31s -> correct PIN succeeds and resets failure count
    mockNowMs += 31_000;
    useSessionStore.getState().setLocked(true);
    const unlocked = await securityUseCases.verifyPin('246810');
    expect(unlocked.valid).toBe(true);
    expect(unlocked.consecutiveFailures).toBe(0);
    expect(useSessionStore.getState().isLocked).toBe(false);

    // Biometric unlock works when enabled, falls back cleanly when cancelled/failed
    await securityUseCases.updateSecurityPreferences({ biometricEnabled: true, autoLockSeconds: 0 });
    useSessionStore.getState().setLastBackgroundAtMs(mockNowMs);
    mockNowMs += 500;
    expect(await securityUseCases.handleForegroundResume()).toBe(true);
    expect(useSessionStore.getState().isLocked).toBe(true);

    biometricSucceeds = false;
    const cancelledBio = await securityUseCases.attemptBiometricUnlock();
    expect(cancelledBio.unlocked).toBe(false);
    expect(useSessionStore.getState().isLocked).toBe(true);

    biometricSucceeds = true;
    const okBio = await securityUseCases.attemptBiometricUnlock();
    expect(okBio.unlocked).toBe(true);
    expect(useSessionStore.getState().isLocked).toBe(false);

    // Completed PIN verification allows owner switch cleanly
    const verifiedSwitch = await ownerUseCases.switchActiveOwner(ownerB.id, { pinVerified: true });
    expect(verifiedSwitch.status).toBe('SWITCHED');

    // Danger Zone reset clears SQLite owners/businesses & SecureStore PIN
    await securityUseCases.resetLocalWorkspaceData();
    expect(await ownerRepo.listActiveOwners()).toHaveLength(0);
    expect(await securityUseCases.isAppLockEnabled()).toBe(false);
    expect(useSessionStore.getState().activeOwnerId).toBeNull();
  });
});
