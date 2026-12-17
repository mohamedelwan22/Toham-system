import { useEffect, useRef, useState } from 'react';

/**
 * خانة كلمة مرور بزرار عين جوه الحقل.
 *
 * الزرار بيقلب نوع الحقل بين `password` و`text`، وبيعرض حالته في `aria-pressed`
 * وفي اسمه العربي («إظهار كلمة المرور» / «إخفاء كلمة المرور»)، فقارئ الشاشة
 * بيقول للمستخدم إيه اللي هيحصل قبل ما يدوس. الزرار `<button type="button">`
 * عادي: بيتوصل بالتاب، وبيتفعّل بـEnter وSpace، ومساحته ٤٤×٤٤ زي باقي عناصر
 * الضغط في النظام، وشكله شفاف فالحقل ما بيتغيّرش.
 *
 * الباسورد المكشوف ما يفضلش في الحقل بعد ما المستخدم يسيب الصفحة: عند `pagehide`
 * (قفل التاب أو الخروج من الصفحة، وده اللي بيسبق حفظ الصفحة في الـbfcache) بنرجّع
 * النوع `password` وبنجرّي الحقل، وبنبلّغ صاحب الشاشة ينضّف القيمة من حالته هو
 * كمان — عشان المتصفح لما يرجع للصفحة ما يلاقيش باسورد ظاهر مستني.
 */
type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** بتنضّف القيمة من صاحب الشاشة لما الحقل يتقفل أو الصفحة تتسيب. */
  onClear?: () => void;
  dir?: 'ltr' | 'rtl';
  autoComplete?: string;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
};

function EyeIcon(): JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function EyeOffIcon(): JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M9.9 5.1A10.9 10.9 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17.4 17.4 0 0 1-3.3 4.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.4 6.9A17.2 17.2 0 0 0 2 12s3.6 6.5 10 6.5a10.4 10.4 0 0 0 4-.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M4 4l16 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M9.9 9.9a3 3 0 0 0 4.2 4.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function PasswordField({
  id,
  value,
  onChange,
  onClear,
  dir,
  autoComplete,
  required,
  invalid,
  describedBy,
  disabled,
}: Props): JSX.Element {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // صاحب الشاشة بيمرّر دالة جديدة كل رسمة؛ بنحتفظ بآخر واحدة عشان الـeffect
  // ما يتنفّذش كل حرف ويتنضّف الحقل تحت إيد اللي بيكتب.
  const clearRef = useRef<Props['onClear']>(onClear);
  clearRef.current = onClear;

  useEffect(() => {
    const reset = (): void => {
      setVisible(false);
      if (inputRef.current) {
        inputRef.current.value = '';
        inputRef.current.type = 'password';
      }
      clearRef.current?.();
    };
    window.addEventListener('pagehide', reset);
    return (): void => {
      window.removeEventListener('pagehide', reset);
      reset();
    };
  }, []);

  return (
    <div className="t-password" dir={dir}>
      <input
        ref={inputRef}
        id={id}
        className={`t-input${invalid ? ' t-input-invalid' : ''}`}
        type={visible ? 'text' : 'password'}
        dir={dir}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        className="t-password-toggle"
        aria-label={visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
        aria-pressed={visible}
        aria-controls={id}
        disabled={disabled}
        onClick={(): void => setVisible((current) => !current)}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}
