/**
 * Locale-independent string order for `.sort()`. It compares UTF-16 code units, exactly like the
 * default sort (and like code-point order for all BMP text below U+D800), so ledger hashes written
 * with the default sort stay valid. Never replace it with `localeCompare`.
 */
export function compareCodePoints(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
