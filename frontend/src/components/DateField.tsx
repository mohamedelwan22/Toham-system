import { useState, type ComponentPropsWithoutRef } from 'react';

type DateFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>;

// Chrome draws an empty date field's placeholder from the browser's own locale,
// so an Arabic page still reads "mm/dd/yyyy", and the input's lang attribute
// does not change it. The native picker stays; only the empty state is ours:
// while the field is empty and unfocused the browser's text is hidden and an
// Arabic prompt sits in its place.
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

  return (
    <span className="date-field">
      <input
        {...rest}
        type="date"
        value={value}
        className={`${className}${showPrompt ? ' date-field-empty' : ''}`.trim()}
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
    </span>
  );
}
