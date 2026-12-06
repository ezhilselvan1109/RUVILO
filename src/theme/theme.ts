import { createContext, createElement, useContext, useState, type ReactNode } from 'react';
import { getGradientConfig, type GradientConfig, type RuviloGradientPreset } from './gradients';
import {
  DarkLedgerTokens,
  DaylightLightTokens,
  VioletLightTokens,
  getThemeTokens,
  type ElevationToken,
  type RuviloDesignTokens,
  type ThemeMode,
} from './tokens';

/**
 * Default RUVILO Violet Light palette preserved for backwards compatibility across
 * non-hooked modules and static stylesheets (`RED-002` D1: Light mode default).
 */
export const AppTheme = VioletLightTokens;

export interface ThemeContextValue {
  mode: ThemeMode;
  tokens: RuviloDesignTokens;
  setThemeMode: (nextMode: ThemeMode) => void;
  toggleThemeMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  tokens: VioletLightTokens,
  setThemeMode: () => undefined,
  toggleThemeMode: () => undefined,
});

export function ThemeProvider({
  initialMode = 'light',
  children,
}: {
  initialMode?: ThemeMode;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  const value: ThemeContextValue = {
    mode,
    tokens: getThemeTokens(mode),
    setThemeMode: setMode,
    toggleThemeMode: () => setMode((prev) => (prev === 'dark' ? 'light' : 'dark')),
  };

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export {
  DarkLedgerTokens,
  DaylightLightTokens,
  VioletLightTokens,
  getGradientConfig,
  getThemeTokens,
};
export type { ElevationToken, GradientConfig, RuviloDesignTokens, RuviloGradientPreset, ThemeMode };
