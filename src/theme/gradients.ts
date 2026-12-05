import type { RuviloDesignTokens } from './tokens';

export type RuviloGradientPreset = 'header' | 'accent' | 'subtleSurface';

export interface GradientConfig {
  readonly colors: readonly [string, string, ...string[]];
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}

export function getGradientConfig(
  tokens: RuviloDesignTokens,
  preset: RuviloGradientPreset = 'header'
): GradientConfig {
  switch (preset) {
    case 'accent':
      return {
        colors:
          tokens.colors.primaryGradient.length >= 2
            ? [
                tokens.colors.primaryGradient[tokens.colors.primaryGradient.length - 2],
                tokens.colors.primaryGradient[tokens.colors.primaryGradient.length - 1],
              ]
            : [tokens.colors.primary, tokens.colors.primaryPressed],
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
      };
    case 'subtleSurface':
      return {
        colors: [tokens.colors.surface, tokens.colors.surfaceTint],
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
      };
    case 'header':
    default:
      return {
        colors: tokens.colors.primaryGradient,
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
      };
  }
}
