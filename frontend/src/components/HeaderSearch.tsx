import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

export type SearchType =
  | 'customer'
  | 'rep'
  | 'offer'
  | 'payment'
  | 'opportunity'
  | 'district'
  | 'note'
  | 'task';

type SearchHit = {
  id: string;
  type: SearchType;
  title: string;
  description: string;
  path: string;
};

type SearchGroup = { type: SearchType; results: SearchHit[] };

type SearchPayload = { query: string; total: number; groups: SearchGroup[] };

/** أسماء المجموعات في القائمة المنسدلة — بنفس أسماء الشاشات في الشريط الجانبي. */
const GROUP_LABELS: Record<SearchType, string> = {
  customer: 'العملاء',
  rep: 'المناديب',
  offer: 'عروض السعر',
  payment: 'الدفعات',
  opportunity: 'الفرص',
  district: 'الأحياء',
  note: 'الملاحظات',
  task: 'المهام',
};

/** البحث بيبدأ من حرفين، زي ما السيرفر بيرفض أقل من كده. */
const MIN_LENGTH = 2;

/** مدة الانتظار بعد آخر حرف قبل ما نطلب من السيرفر. */
const DEBOUNCE_MS = 300;

/**
 * خانة البحث في هيدر لوحة التحكم.
 *
 * المندوب بيكتب اسم عميل أو رقم عرض أو حي، والطلب بيتأخر ٣٠٠ ملّي ثانية بعد
 * آخر حرف (debounce) عشان ما يبعتش طلب لكل ضغطة، والبحث نفسه بيبدأ من حرفين.
 * النتايج بتيجي مجمّعة بالنوع من /api/search، والضغط على أي نتيجة بيودّي على
 * صفحتها. القائمة بتقفل بالضغط برة الخانة أو بـEscape، وبتفتح تاني بمجرد ما
 * المستخدم يكتب.
 */
export default function HeaderSearch(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState('');
  const [needle, setNeedle] = useState('');
  const [open, setOpen] = useState(false);
  // -1 يعني مفيش نتيجة متحددة بالكيبورد.
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const timer = setTimeout(() => setNeedle(text.trim()), DEBOUNCE_MS);
    return (): void => clearTimeout(timer);
  }, [text]);

  const search = useQuery({
    queryKey: ['search', needle],
    queryFn: async () =>
      (await api.get('/search', { params: { q: needle } })).data.data as SearchPayload,
    enabled: needle.length >= MIN_LENGTH,
    staleTime: 30_000,
    // مفتاح جديد لكل نص: نتيجة نص قديم ما تظهرش تحت نص جديد وهو بيتحمّل.
    gcTime: 60_000,
  });

  const groups = search.data?.groups ?? [];
  const flat = groups.flatMap((group) => group.results);
  const tooShort = needle.length < MIN_LENGTH;
  const searching = search.isFetching;

  // نتيجة نص قديم مش نتيجة النص اللي مكتوب دلوقتي.
  const resultsMatch = search.data?.query === needle;

  // القائمة بتقفل لو الصفحة اتغيّرت (يعني الضغط على نتيجة راح لصفحته).
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  // الضغط برة الخانة يقفل القائمة.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent | TouchEvent): void => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return (): void => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  const goTo = (path: string): void => {
    setOpen(false);
    setActive(-1);
    setText('');
    setNeedle('');
    inputRef.current?.blur();
    navigate(path);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (flat.length === 0) return;
      event.preventDefault();
      setOpen(true);
      setActive((current) => {
        if (event.key === 'ArrowDown') return current >= flat.length - 1 ? 0 : current + 1;
        return current <= 0 ? flat.length - 1 : current - 1;
      });
      return;
    }
    if (event.key === 'Enter' && active >= 0 && flat[active]) {
      event.preventDefault();
      goTo(flat[active].path);
    }
  };

  const showPanel = open && !tooShort;

  // فهرس كل نتيجة في القائمة المسطّحة، عشان التحديد بالكيبورد يطابق اللي معروض.
  let index = -1;

  return (
    <div className="t-hero-search" ref={boxRef}>
      <svg
        className="t-hero-search-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.6-3.6" />
      </svg>
      <input
        ref={inputRef}
        type="search"
        className="t-hero-search-input"
        placeholder="ابحث عن عميل، مندوب، عرض، دفعة، أو حي"
        aria-label="بحث في العملاء والمناديب والعروض والدفعات والفرص والأحياء والملاحظات والمهام"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="header-search-results"
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `header-search-option-${active}` : undefined}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          if (!tooShort) setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />

      {showPanel ? (
        <div
          className="t-search-panel"
          id="header-search-results"
          role="listbox"
          aria-label="نتائج البحث"
        >
          {search.isError ? (
            <p className="t-search-note" role="alert">
              تعذر إتمام البحث. حاول مرة أخرى بعد لحظة.
            </p>
          ) : searching && !resultsMatch ? (
            <p className="t-search-note" aria-live="polite">
              جارٍ البحث…
            </p>
          ) : resultsMatch && flat.length === 0 ? (
            <div className="t-search-empty" aria-live="polite">
              <p className="t-search-empty-title">لا توجد نتائج مطابقة لـ «{needle}»</p>
              <p className="t-search-note">
                ابحث باسم عميل أو مندوب، أو رقم عرض أو دفعة، أو اسم حي أو ملاحظة.
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.type}
                className="t-search-group"
                role="group"
                aria-label={GROUP_LABELS[group.type]}
              >
                <p className="t-search-group-title">{GROUP_LABELS[group.type]}</p>
                {group.results.map((hit) => {
                  index += 1;
                  const optionIndex = index;
                  return (
                    <button
                      key={`${hit.type}-${hit.id}`}
                      type="button"
                      id={`header-search-option-${optionIndex}`}
                      role="option"
                      aria-selected={active === optionIndex}
                      className="t-search-item"
                      // onMouseDown بيمنع الـinput من فقد التركيز قبل الضغط،
                      // فالضغط على النتيجة ما يقفلش القائمة قبل ما تتنفّذ.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => goTo(hit.path)}
                      onMouseEnter={() => setActive(optionIndex)}
                    >
                      <span className="t-search-item-title">{hit.title}</span>
                      <span className="t-search-item-desc">{hit.description}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
