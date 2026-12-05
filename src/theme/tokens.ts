export type ThemeMode = 'dark' | 'light';

export interface TypographyToken {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: '400' | '500' | '600' | '700';
  readonly letterSpacing: number;
}

export interface ElevationToken {
  readonly shadowColor: string;
  readonly shadowOffset: { readonly width: number; readonly height: number };
  readonly shadowOpacity: number;
  readonly shadowRadius: number;
  readonly elevation: number;
}

export interface RuviloDesignTokens {
  readonly mode: ThemeMode;
  readonly colors: {
    readonly background: string;
    readonly surface: string;
    readonly surfaceAlt: string;
    readonly surfaceElevated: string;
    readonly surfacePressed: string;
    readonly surfaceTint: string;
    readonly card: string;
    readonly inputBackground: string;
    readonly navigationBackground: string;
    readonly primary: string;
    readonly primaryPressed: string;
    readonly primaryGradient: readonly [string, string, ...string[]];
    readonly primaryText: string;
    readonly primarySoft: string;
    readonly secondary: string;
    readonly secondaryText: string;
    readonly textPrimary: string;
    readonly textSecondary: string;
    readonly textMuted: string;
    readonly textDisabled: string;
    readonly headerText: string;
    readonly headerSubtext: string;
    readonly headerSurface: string;
    readonly headerBorder: string;
    readonly success: string;
    readonly successBg: string;
    readonly warning: string;
    readonly warningBg: string;
    readonly error: string;
    readonly errorBg: string;
    readonly info: string;
    readonly infoBg: string;
    readonly border: string;
    readonly divider: string;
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
    readonly display: TypographyToken;
    readonly h1: TypographyToken;
    readonly h2: TypographyToken;
    readonly h3: TypographyToken;
    readonly body: TypographyToken;
    readonly bodySmall: TypographyToken;
    readonly label: TypographyToken;
    readonly caption: TypographyToken;
    readonly button: TypographyToken;
  };
  readonly spacing: {
    readonly xxs: 2;
    readonly xs: 4;
    readonly sm: 8;
    readonly mdCompact: 12;
    readonly md: 16;
    readonly mdPlus: 20;
    readonly lg: 24;
    readonly xl: 32;
    readonly xlPlus: 40;
    readonly xxl: 48;
  };
  readonly radius: {
    readonly xs: 4;
    readonly sm: 6;
    readonly md: 10;
    readonly lg: 14;
    readonly xl: 20;
    readonly pill: 999;
    readonly small: 8;
    readonly medium: 12;
    readonly large: 16;
    readonly card: 16;
    readonly button: 12;
    readonly input: 12;
    readonly modal: 24;
  };
  readonly elevation: {
    readonly none: ElevationToken;
    readonly card: ElevationToken;
    readonly sheet: ElevationToken;
    readonly floating: ElevationToken;
  };
  readonly minTouchTargetDp: 48;
  readonly motion: {
    readonly fastMs: 120;
    readonly normalMs: 200;
    readonly sheetMs: 260;
    readonly reduceMotionFallback: true;
  };
}

const DISPLAY_TOKEN: TypographyToken = {
  fontSize: 28,
  lineHeight: 34,
  fontWeight: '700',
  letterSpacing: -0.4,
};

const H1_TOKEN: TypographyToken = {
  fontSize: 22,
  lineHeight: 28,
  fontWeight: '700',
  letterSpacing: -0.2,
};

const H2_TOKEN: TypographyToken = {
  fontSize: 18,
  lineHeight: 24,
  fontWeight: '700',
  letterSpacing: -0.1,
};

const H3_TOKEN: TypographyToken = {
  fontSize: 16,
  lineHeight: 22,
  fontWeight: '600',
  letterSpacing: 0,
};

const BODY_LG_TOKEN: TypographyToken = {
  fontSize: 15,
  lineHeight: 22,
  fontWeight: '500',
  letterSpacing: 0,
};

const BODY_TOKEN: TypographyToken = {
  fontSize: 14,
  lineHeight: 20,
  fontWeight: '400',
  letterSpacing: 0,
};

const LABEL_TOKEN: TypographyToken = {
  fontSize: 13,
  lineHeight: 18,
  fontWeight: '600',
  letterSpacing: 0.2,
};

const CAPTION_TOKEN: TypographyToken = {
  fontSize: 12,
  lineHeight: 16,
  fontWeight: '500',
  letterSpacing: 0.2,
};

const OVERLINE_TOKEN: TypographyToken = {
  fontSize: 11,
  lineHeight: 14,
  fontWeight: '700',
  letterSpacing: 0.8,
};

const BUTTON_TOKEN: TypographyToken = {
  fontSize: 15,
  lineHeight: 20,
  fontWeight: '600',
  letterSpacing: 0.1,
};

const SHARED_TYPOGRAPHY: RuviloDesignTokens['typography'] = {
  displayHero: DISPLAY_TOKEN,
  headingXl: H1_TOKEN,
  headingLg: H2_TOKEN,
  headingMd: H3_TOKEN,
  bodyLg: BODY_LG_TOKEN,
  bodyMd: BODY_TOKEN,
  labelMd: LABEL_TOKEN,
  captionSm: CAPTION_TOKEN,
  overlineXs: OVERLINE_TOKEN,
  display: DISPLAY_TOKEN,
  h1: H1_TOKEN,
  h2: H2_TOKEN,
  h3: H3_TOKEN,
  body: BODY_LG_TOKEN,
  bodySmall: BODY_TOKEN,
  label: LABEL_TOKEN,
  caption: CAPTION_TOKEN,
  button: BUTTON_TOKEN,
};

const SHARED_SPACING: RuviloDesignTokens['spacing'] = {
  xxs: 2,
  xs: 4,
  sm: 8,
  mdCompact: 12,
  md: 16,
  mdPlus: 20,
  lg: 24,
  xl: 32,
  xlPlus: 40,
  xxl: 48,
};

const SHARED_RADIUS: RuviloDesignTokens['radius'] = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
  small: 8,
  medium: 12,
  large: 16,
  card: 16,
  button: 12,
  input: 12,
  modal: 24,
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
    surfaceTint: '#1E293B',
    card: '#1E293B',
    inputBackground: '#263349',
    navigationBackground: '#1E293B',
    primary: '#3B82F6',
    primaryPressed: '#2563EB',
    primaryGradient: ['#0F172A', '#1E293B'],
    primaryText: '#FFFFFF',
    primarySoft: 'rgba(29, 78, 216, 0.22)',
    secondary: '#263349',
    secondaryText: '#F8FAFC',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    textDisabled: '#64748B',
    headerText: '#F8FAFC',
    headerSubtext: '#CBD5E1',
    headerSurface: '#263349',
    headerBorder: '#334155',
    success: '#22C55E',
    successBg: 'rgba(20, 83, 45, 0.48)',
    warning: '#F59E0B',
    warningBg: 'rgba(120, 53, 15, 0.45)',
    error: '#EF4444',
    errorBg: 'rgba(127, 29, 29, 0.45)',
    info: '#38BDF8',
    infoBg: 'rgba(12, 74, 110, 0.45)',
    border: '#334155',
    divider: '#334155',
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
  elevation: {
    none: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    },
    card: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.16,
      shadowRadius: 3,
      elevation: 1,
    },
    sheet: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 10,
      elevation: 6,
    },
    floating: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.35,
      shadowRadius: 12,
      elevation: 8,
    },
  },
  minTouchTargetDp: 48,
  motion: SHARED_MOTION,
};

/**
 * RUVILO Violet Light palette derived from the project owner's reference images.
 * Also exported as `DaylightLightTokens` for backward compatibility with existing consumers.
 */
export const VioletLightTokens: RuviloDesignTokens = {
  mode: 'light',
  colors: {
    background: '#F6F4FC',
    surface: '#FFFFFF',
    surfaceAlt: '#EFEBFB',
    surfaceElevated: '#F8F7FC',
    surfacePressed: '#EDE9FE',
    surfaceTint: '#F3EFFD',
    card: '#FFFFFF',
    inputBackground: '#F8F7FC',
    navigationBackground: '#FFFFFF',
    primary: '#6D28D9',
    primaryPressed: '#5B21B6',
    primaryGradient: ['#4C1D95', '#6D28D9', '#7C3AED'],
    primaryText: '#FFFFFF',
    primarySoft: '#EDE9FE',
    secondary: '#EDE9FE',
    secondaryText: '#5B21B6',
    textPrimary: '#1E1B4B',
    textSecondary: '#47456E',
    textMuted: '#625E84',
    textDisabled: '#938FB0',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.86)',
    headerSurface: 'rgba(255, 255, 255, 0.18)',
    headerBorder: 'rgba(255, 255, 255, 0.28)',
    success: '#15803D',
    successBg: '#DCFCE7',
    warning: '#9A4E04',
    warningBg: '#FEF3C7',
    error: '#B91C1C',
    errorBg: '#FEE2E2',
    info: '#4338CA',
    infoBg: '#E0E7FF',
    border: '#E5E0F6',
    divider: '#ECE8F8',
    borderFocus: '#6D28D9',
    overlayScrim: 'rgba(30, 27, 75, 0.48)',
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
  elevation: {
    none: {
      shadowColor: '#1E1B4B',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    },
    card: {
      shadowColor: '#4C1D95',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 6,
      elevation: 2,
    },
    sheet: {
      shadowColor: '#1E1B4B',
      shadowOffset: { width: 0, height: -2 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 6,
    },
    floating: {
      shadowColor: '#4C1D95',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.14,
      shadowRadius: 10,
      elevation: 8,
    },
  },
  minTouchTargetDp: 48,
  motion: SHARED_MOTION,
};

export const DaylightLightTokens: RuviloDesignTokens = VioletLightTokens;

export function getThemeTokens(mode: ThemeMode): RuviloDesignTokens {
  return mode === 'light' ? VioletLightTokens : DarkLedgerTokens;
}
