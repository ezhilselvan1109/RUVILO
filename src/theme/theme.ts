import { createContext, createElement, useContext, useState, type ReactNode } from 'react';
import {
  DarkLedgerTokens,
  DaylightLightTokens,
  getThemeTokens,
  type RuviloDesignTokens,
  type ThemeMode,
} from './tokens';

/**
 * Default dark-ledger palette preserved for backwards compatibility across
 * non-hooked modules and static stylesheets.
 */
export const AppTheme = DarkLedgerTokens;

export interface ThemeContextValue {
  mode: ThemeMode;
  tokens: RuviloDesignTokens;
  setThemeMode: (nextMode: ThemeMode) => void;
  toggleThemeMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'dark',
  tokens: DarkLedgerTokens,
  setThemeMode: () => undefined,
  toggleThemeMode: () => undefined,
});

export function ThemeProvider({
  initialMode = 'dark',
  children,
}: {
  initialMode?: ThemeMode;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  const value: ThemeContextValue = {
    mode,
    tokens: mode === 'light' ? DaylightLightTokens : DarkLedgerTokens,
    setThemeMode: setMode,
    toggleThemeMode: () => setMode((prev) => (prev === 'dark' ? 'light' : 'dark')),
  };

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export { DarkLedgerTokens, DaylightLightTokens, getThemeTokens };
export type { RuviloDesignTokens, ThemeMode };
