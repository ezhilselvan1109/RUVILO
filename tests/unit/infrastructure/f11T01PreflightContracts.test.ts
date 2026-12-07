import fs from 'node:fs';
import path from 'node:path';
import { LATEST_SCHEMA_VERSION } from '@database/migrations';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('F11-T01 Live Technical Preflight Contracts', () => {
  test('pins Expo SDK 55 baseline plus expo-print and expo-sharing without upgrading core runtime', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['expo']).toBe('55.0.32');
    expect(pkg.dependencies['react']).toBe('19.2.0');
    expect(pkg.dependencies['react-native']).toBe('0.83.10');
    expect(pkg.dependencies['expo-file-system']).toBe('55.0.26');
    expect(pkg.dependencies['expo-print']).toBe('~55.0.19');
    expect(pkg.dependencies['expo-sharing']).toBe('~55.0.25');

    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { version: string }>;
    };
    expect(lock.packages['node_modules/expo-print']?.version).toBe('55.0.19');
    expect(lock.packages['node_modules/expo-sharing']?.version).toBe('55.0.25');
  });

  test('preserves app.json Android security config and custom plugins alongside expo-sharing', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')) as {
      expo: {
        platforms: string[];
        newArchEnabled: boolean;
        android: { package: string; allowBackup: boolean };
        plugins: unknown[];
      };
    };

    expect(appJson.expo.platforms).toEqual(['android']);
    expect(appJson.expo.newArchEnabled).toBe(true);
    expect(appJson.expo.android.package).toBe('com.ruvilo.app');
    expect(appJson.expo.android.allowBackup).toBe(false);
    expect(appJson.expo.plugins).toContain('./plugins/withSqlCipherOpenSsl');
    expect(appJson.expo.plugins).toContain('./plugins/withFlagSecure');
    expect(appJson.expo.plugins).toContain('expo-sharing');
  });

  test('exposes installed expo-print, expo-sharing, and SAF TypeScript contracts without schema or W4-F11 route drift', () => {
    expect(LATEST_SCHEMA_VERSION).toBe(3);
    expect(fs.existsSync(path.join(ROOT, 'src/features/backup/screens/BackupRestoreHubScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src/features/restore/screens/DriveRestoreFlowScreen.tsx'))).toBe(true);

    const navTypes = fs.readFileSync(path.join(ROOT, 'src/navigation/types.ts'), 'utf8');
    expect(navTypes).not.toContain('ConsolidatedReports');
    expect(navTypes).toContain('IncomeDetail');
    expect(navTypes).toContain('ExpenseDetail');
    expect(navTypes).toContain('SalarySlip');

    const printTypes = fs.readFileSync(
      path.join(ROOT, 'node_modules/expo-print/build/Print.d.ts'),
      'utf8'
    );
    expect(printTypes).toContain('function printToFileAsync');

    const sharingTypes = fs.readFileSync(
      path.join(ROOT, 'node_modules/expo-sharing/build/src/Sharing.d.ts'),
      'utf8'
    );
    expect(sharingTypes).toContain('function isAvailableAsync');
    expect(sharingTypes).toContain('function shareAsync');

    const fsTypes = fs.readFileSync(
      path.join(ROOT, 'node_modules/expo-file-system/build/FileSystem.d.ts'),
      'utf8'
    );
    expect(fsTypes).toContain('pickDirectoryAsync');
    expect(fsTypes).toContain('createFile(name: string, mimeType: string | null): File');
  });
});
