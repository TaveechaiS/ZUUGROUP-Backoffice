/**
 * TASK-315: rules for typed numbers. Inputs are text (not type="number"), so a mouse wheel or an
 * arrow key never changes the value by a step. Forms keep their own validation messages; these
 * rules only stop characters that can never be valid and give the browser a `pattern`.
 */
export type NumberKind = 'count' | 'money';

const PARTIAL: Record<NumberKind, RegExp> = {
  count: /^\d*$/,
  money: /^\d*(\.\d{0,2})?$/,
};

/**
 * The text to keep after a keystroke or paste, or null to keep the previous value.
 * Thousands separators and spaces are dropped so a pasted "1,000" becomes "1000".
 */
export function cleanNumberText(raw: string, kind: NumberKind): string | null {
  const text = raw.replace(/[,\s]/g, '');
  return PARTIAL[kind].test(text) ? text : null;
}

/** HTML `pattern` for a complete value; `positive` rejects zero (e.g. quantity >= 1). */
export function numberPattern(kind: NumberKind, positive: boolean): string {
  if (kind === 'count') return positive ? '[1-9][0-9]*' : '[0-9]+';
  return positive ? '(?=.*[1-9])[0-9]+(\\.[0-9]{1,2})?' : '[0-9]+(\\.[0-9]{1,2})?';
}
