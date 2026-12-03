const SENSITIVE_KEY_PATTERN =
  /(passphrase|password|pin|secret|token|key|keyhex|dek|kek|cipher|authorization|recovery)/i;

const PRAGMA_KEY_PATTERN = /(PRAGMA\s+(?:rekey|key)\s*=\s*)("x'[0-9a-fA-F]+'"|'[^']*'|"[^"]*")/gi;
const BEARER_PATTERN = /(Bearer\s+)[A-Za-z0-9._-]+/gi;

export function redactText(input: string): string {
  return input
    .replace(PRAGMA_KEY_PATTERN, '$1[REDACTED]')
    .replace(BEARER_PATTERN, '$1[REDACTED]');
}

export function sanitizeMetadata(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      clean[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      clean[k] = redactText(v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = sanitizeMetadata(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export const Logger = {
  info(scope: string, message: string, meta?: Record<string, unknown>): void {
    const safeMsg = redactText(message);
    const safeMeta = sanitizeMetadata(meta);
    if (safeMeta) {
      console.info(`[RUVILO][${scope}] ${safeMsg}`, safeMeta);
    } else {
      console.info(`[RUVILO][${scope}] ${safeMsg}`);
    }
  },

  warn(scope: string, message: string, meta?: Record<string, unknown>): void {
    const safeMsg = redactText(message);
    const safeMeta = sanitizeMetadata(meta);
    if (safeMeta) {
      console.warn(`[RUVILO][${scope}] ${safeMsg}`, safeMeta);
    } else {
      console.warn(`[RUVILO][${scope}] ${safeMsg}`);
    }
  },

  error(scope: string, message: string, err?: unknown, meta?: Record<string, unknown>): void {
    const safeMsg = redactText(message);
    const errText = err instanceof Error ? redactText(err.message) : err ? redactText(String(err)) : undefined;
    const safeMeta = sanitizeMetadata(meta);
    console.error(`[RUVILO][${scope}] ${safeMsg}`, {
      error: errText,
      ...safeMeta,
    });
  },
};
