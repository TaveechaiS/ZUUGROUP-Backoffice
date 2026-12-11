import type { InputHTMLAttributes } from 'react';
import { cleanNumberText, numberPattern, type NumberKind } from '@/lib/number-text';

type NumberInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'inputMode' | 'value' | 'onChange' | 'min' | 'max' | 'step' | 'pattern'
> & {
  value: string;
  onChange: (value: string) => void;
  /** `count`: whole numbers. `money`: up to 2 decimal places. */
  kind: NumberKind;
  /** Reject zero in the browser's own validation (e.g. quantity >= 1, amount > 0). */
  positive?: boolean;
};

/**
 * TASK-315: numeric field without type="number", so scrolling or arrow keys cannot change the
 * value. Mobile still shows a numeric keypad through `inputMode`.
 */
export default function NumberInput({
  value,
  onChange,
  kind,
  positive = false,
  ...rest
}: NumberInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode={kind === 'money' ? 'decimal' : 'numeric'}
      autoComplete="off"
      pattern={numberPattern(kind, positive)}
      value={value}
      onChange={(event) => {
        const next = cleanNumberText(event.target.value, kind);
        if (next !== null) onChange(next);
      }}
    />
  );
}
