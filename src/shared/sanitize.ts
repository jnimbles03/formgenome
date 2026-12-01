/**
 * Escapes HTML entities to prevent XSS when inserting into innerHTML.
 * MUST be used on every user/API-derived value before innerHTML insertion.
 */
export function escapeHtml(unsafe: string | null | undefined): string {
  if (unsafe == null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Coerces an API/storage value to a finite number, returning `fallback`
 * otherwise. Values typed as numbers may still arrive as arbitrary strings.
 */
export function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

