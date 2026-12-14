import { useState, type ReactNode } from 'react';

/**
 * شريط الفلاتر الموحّد.
 *
 * على الشاشة الواسعة: صف واحد من الحقول. على الهاتف: زر «تصفية» يفتحها،
 * فالصفحة تبدأ بالمحتوى بدل ما تبدأ بخمسة حقول.
 * الفلاتر النشطة تظهر تحته كشرائح قابلة للإزالة، مع «مسح الكل» في آخرها.
 */
export type ActiveFilter = {
  key: string;
  label: string;
  onClear: () => void;
};

type FilterBarProps = {
  children: ReactNode;
  active?: ActiveFilter[];
  onClearAll?: () => void;
  label?: string;
};

const IconFilter = () => (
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
    <path d="M4 6h16M7 12h10M10 18h4" />
  </svg>
);

const IconX = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export default function FilterBar({
  children,
  active = [],
  onClearAll,
  label = 'تصفية',
}: FilterBarProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const count = active.length;

  return (
    <div className="t-filter-bar" data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="t-btn t-filter-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <IconFilter />
          {label}
        </span>
        {count > 0 && (
          <span className="t-filter-count" aria-label={`${count} فلتر نشط`}>
            {count}
          </span>
        )}
      </button>

      <div className="t-filter-fields">{children}</div>

      {count > 0 && (
        <div className="t-filter-chips">
          {active.map((filter) => (
            <button
              key={filter.key}
              type="button"
              className="t-chip t-chip-remove"
              onClick={filter.onClear}
              aria-label={`إزالة فلتر ${filter.label}`}
            >
              {filter.label}
              <IconX />
            </button>
          ))}
          {onClearAll && (
            <button type="button" className="t-btn t-btn-ghost t-btn-sm" onClick={onClearAll}>
              مسح الكل
            </button>
          )}
        </div>
      )}
    </div>
  );
}
