import { useRef, type ComponentPropsWithoutRef } from 'react';

type DateFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>;

// Chrome draws a native date input in its own locale and, on an RTL page, it
// paints the value outside the field's own box. So the field the rep sees is
// ours: a plain box with dd/MM/yyyy inside it. The native input still sits on
// top of it (transparent) so the picker, the keyboard editing and the value
// all stay native, and clicking anywhere in the box opens the calendar.
const dayLabel = (value: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value);
};

const IconCalendar = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
);

export default function DateField({ className = '', value, ...rest }: DateFieldProps): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const empty = value === undefined || value === null || value === '';

  return (
    <span className={`t-date ${className}`.trim()}>
      <span className={`t-date-text${empty ? ' t-date-text--empty' : ''}`} aria-hidden="true">
        {empty ? 'اختر التاريخ' : dayLabel(String(value))}
      </span>
      <span className="t-date-icon" aria-hidden="true">
        <IconCalendar />
      </span>
      <input
        {...rest}
        ref={inputRef}
        type="date"
        value={value}
        className="t-date-native"
        onClick={() => {
          try {
            inputRef.current?.showPicker?.();
          } catch {
            // A browser that refuses showPicker still opens the picker on the
            // input itself; nothing to recover here.
          }
        }}
      />
    </span>
  );
}
