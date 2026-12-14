import { useState, type ComponentPropsWithoutRef } from 'react';

type DateFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>;

// Chrome draws a date field in the browser's own locale, so an Arabic page
// still reads "12/13/2026" next to the dates the app prints as 13/12/2026, and
// the input's lang attribute does not change it. The native picker stays; only
// the text is ours: while the field is unfocused the browser's own text is
// hidden and the app's dd/MM/yyyy sits in its place. Focusing the field hands
// it back to the browser for editing and for the picker.
const dayLabel = (value: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value);
};

export default function DateField({
  className = '',
  value,
  onFocus,
  onBlur,
  ...rest
}: DateFieldProps): JSX.Element {
  const [focused, setFocused] = useState(false);
  const empty = value === undefined || value === null || value === '';
  const showPrompt = empty && !focused;
  const showValue = !empty && !focused;

  const stateClass = showPrompt ? ' date-field-empty' : showValue ? ' date-field-covered' : '';

  return (
    <span className="date-field">
      <input
        {...rest}
        type="date"
        value={value}
        className={`${className}${stateClass}`.trim()}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
      {showPrompt && (
        <span className="date-field-prompt" aria-hidden="true">
          اختر التاريخ
        </span>
      )}
      {showValue && (
        <span className="date-field-value" aria-hidden="true">
          {dayLabel(String(value))}
        </span>
      )}
    </span>
  );
}
