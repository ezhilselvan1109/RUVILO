export type ThemeMode = 'dark' | 'light';

export interface TypographyToken {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: '400' | '500' | '600' | '700';
  readonly letterSpacing: number;
}

export interface RuviloDesignTokens {
  readonly mode: ThemeMode;
  readonly colors: {
    readonly background: string;
    readonly surface: string;
    readonly surfaceAlt: string;
    readonly surfaceElevated: string;
    readonly surfacePressed: string;
    readonly primary: string;
    readonly primaryText: string;
    readonly primarySoft: string;
    readonly textPrimary: string;
    readonly textSecondary: string;
    readonly textMuted: string;
    readonly success: string;
    readonly successBg: string;
    readonly warning: string;
    readonly warningBg: string;
    readonly error: string;
    readonly errorBg: string;
    readonly info: string;
    readonly infoBg: string;
    readonly border: string;
    readonly borderFocus: string;
    readonly overlayScrim: string;
    readonly channels: {
      readonly cash: string;
      readonly upi: string;
      readonly bank: string;
      readonly card: string;
    };
  };
  readonly typography: {
    readonly displayHero: TypographyToken;
    readonly headingXl: TypographyToken;
    readonly headingLg: TypographyToken;
    readonly headingMd: TypographyToken;
    readonly bodyLg: TypographyToken;
    readonly bodyMd: TypographyToken;
    readonly labelMd: TypographyToken;
    readonly captionSm: TypographyToken;
    readonly overlineXs: TypographyToken;
  };
  readonly spacing: {
    readonly xxs: 2;
    readonly xs: 4;
    readonly sm: 8;
    readonly mdCompact: 12;
    readonly md: 16;
    readonly lg: 24;
    readonly xl: 32;
    readonly xxl: 48;
  };
  readonly radius: {
    readonly xs: 4;
    readonly sm: 6;
    readonly md: 10;
    readonly lg: 14;
    readonly xl: 20;
    readonly pill: 999;
  };
  readonly minTouchTargetDp: 48;
  readonly motion: {
    readonly fastMs: 120;
    readonly normalMs: 200;
    readonly sheetMs: 260;
    readonly reduceMotionFallback: true;
  };
}

const SHARED_TYPOGRAPHY: RuviloDesignTokens['typography'] = {
  displayHero: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4 },
  headingXl: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  headingLg: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.1 },
  headingMd: { fontSize: 16, lineHeight: 22, fontWeight: '600', letterSpacing: 0 },
  bodyLg: { fontSize: 15, lineHeight: 22, fontWeight: '500', letterSpacing: 0 },
  bodyMd: { fontSize: 14, lineHeight: 20, fontWeight: '400', letterSpacing: 0 },
  labelMd: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.2 },
  captionSm: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.2 },
  overlineXs: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.8 },
};

const SHARED_SPACING: RuviloDesignTokens['spacing'] = {
  xxs: 2,
  xs: 4,
  sm: 8,
  mdCompact: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

const SHARED_RADIUS: RuviloDesignTokens['radius'] = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
};

const SHARED_MOTION: RuviloDesignTokens['motion'] = {
  fastMs: 120,
  normalMs: 200,
  sheetMs: 260,
  reduceMotionFallback: true,
};

export const DarkLedgerTokens: RuviloDesignTokens = {
  mode: 'dark',
  colors: {
    background: '#0F172A',
    surface: '#1E293B',
    surfaceAlt: '#334155',
    surfaceElevated: '#263349',
    surfacePressed: '#334155',
    primary: '#3B82F6',
    primaryText: '#FFFFFF',
    primarySoft: 'rgba(29, 78, 216, 0.22)',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    success: '#22C55E',
    successBg: 'rgba(20, 83, 45, 0.48)',
    warning: '#F59E0B',
    warningBg: 'rgba(120, 53, 15, 0.45)',
    error: '#EF4444',
    errorBg: 'rgba(127, 29, 29, 0.45)',
    info: '#38BDF8',
    infoBg: 'rgba(12, 74, 110, 0.45)',
    border: '#334155',
    borderFocus: '#60A5FA',
    overlayScrim: 'rgba(2, 6, 23, 0.72)',
    channels: {
      cash: '#10B981',
      upi: '#8B5CF6',
      bank: '#3B82F6',
      card: '#F97316',
    },
  },
  typography: SHARED_TYPOGRAPHY,
  spacing: SHARED_SPACING,
  radius: SHARED_RADIUS,
  minTouchTargetDp: 48,
  motion: SHARED_MOTION,
};

export const DaylightLightTokens: RuviloDesignTokens = {
  mode: 'light',
  colors: {
    background: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceAlt: '#F1F5F9',
    surfaceElevated: '#F1F5F9',
    surfacePressed: '#E2E8F0',
    primary: '#2563EB',
    primaryText: '#FFFFFF',
    primarySoft: '#DBEAFE',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    success: '#15803D',
    successBg: '#DCFCE7',
    warning: '#B45309',
    warningBg: '#FEF3C7',
    error: '#B91C1C',
    errorBg: '#FEE2E2',
    info: '#0369A1',
    infoBg: '#E0F2FE',
    border: '#CBD5E1',
    borderFocus: '#2563EB',
    overlayScrim: 'rgba(15, 23, 42, 0.52)',
    channels: {
      cash: '#047857',
      upi: '#6D28D9',
      bank: '#1D4ED8',
      card: '#C2410C',
    },
  },
  typography: SHARED_TYPOGRAPHY,
  spacing: SHARED_SPACING,
  radius: SHARED_RADIUS,
  minTouchTargetDp: 48,
  motion: SHARED_MOTION,
};

export function getThemeTokens(mode: ThemeMode): RuviloDesignTokens {
  return mode === 'light' ? DaylightLightTokens : DarkLedgerTokens;
}
