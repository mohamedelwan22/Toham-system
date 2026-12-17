import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, errorMessage, type OpportunityStatus, type OfferStatus } from '../lib/api';
import { useAuth } from '../lib/auth';
import StatusBadge from '../components/StatusBadge';
import FilterBar, { type ActiveFilter } from '../components/FilterBar';
import CustomerHistoryModal from '../components/CustomerHistoryModal';
import DateField from '../components/DateField';
import { PHONE_INVALID_MESSAGE, normalizeSaudiPhone, validateSaudiPhone } from '../lib/zodSchema';
import '../styles/toham.css';

type Row = {
  id: string;
  name: string;
  visitDate: string;
  result: string;
  status: OpportunityStatus;
  hidden: boolean;
  district: { name: string };
  lead: { id: string; clientName: string; phone: string } | null;
  // بادج «رفض قبل كده»: الخادم بيحسبه من رقم جوال العميل.
  customerRejectedBefore?: boolean;
};

type ClientForm = {
  clientName: string;
  phone: string;
};

type ClientErrors = Partial<Record<keyof ClientForm, string>>;

// FR-04 / FR-05: the conversion is the only place a client's phone is typed,
// and it is checked here at the field, with the API applying the same rule.
const clientSchema = z.object({
  clientName: z.string().trim().min(1, 'اسم العميل مطلوب'),
  phone: z
    .string()
    .trim()
    .min(1, 'جوال العميل مطلوب')
    .refine((value) => validateSaudiPhone(value) !== null, PHONE_INVALID_MESSAGE),
});

// FR-02 / FR-03: a visit carries exactly five fields — name, district, visit
// date, result, and the rep (from the session, never typed). No client name and
// no phone: those are recorded at conversion (FR-04).
const opportunitySchema = z.object({
  name: z.string().trim().min(1, 'اسم الفرصة مطلوب'),
  districtId: z.string().min(1, 'اختر الحي'),
  visitDate: z.string().min(1, 'تاريخ الزيارة مطلوب'),
  result: z.string().trim().min(1, 'نتيجة الزيارة مطلوبة'),
});

type OpportunityForm = z.infer<typeof opportunitySchema>;
type OpportunityErrors = Partial<Record<keyof OpportunityForm, string>>;

// القائمة الافتراضية تعرض الفرص المفتوحة فقط. العرض المرسل والمعتمد والمرفوض
// انتقلت إلى قائمة العروض، وتظهر هنا عند طلب حالتها صريحة.
// الشاشة تعرض الفرص وحدها. العميل المحتمل له شاشته المستقلة «العملاء المحتملون».
const OPEN_FILTER = 'opportunity';

const STATUS_OPTIONS: Array<{ value: OpportunityStatus; label: string }> = [
  { value: 'opportunity', label: 'فرصة' },
  { value: 'offer_sent', label: 'عرض مُرسل' },
  { value: 'approved', label: 'معتمد' },
];

const emptyForm = (visitDate: string): OpportunityForm => ({
  name: '',
  districtId: '',
  result: '',
  visitDate,
});

// The device clock is only a fallback. The server's registration day is the
// authority (FR-02), because the phone can sit in another timezone or another day.
const localDay = () => {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

// YYYY-MM-DD -> dd/mm/yyyy without going through Date, so the printed day is the
// day that was stored and never shifts with the timezone.
const formatDay = (value: string) => {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
};

const visitDateRuleMessage = (day: string) =>
  `تاريخ الزيارة لازم يكون تاريخ التسجيل نفسه (${formatDay(day)}). سجّل الزيارة في يومها.`;

// An offer only makes sense once the opportunity has a client behind it.
const OFFER_STATUSES: OpportunityStatus[] = ['lead', 'offer_sent', 'approved', 'rejected'];

// Dates are shown Gregorian, Latin digits, dd/MM/yyyy, matching the date inputs.
const formatDate = (value: string | Date) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
};

const IconPlus = () => (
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
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const IconConvert = () => (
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
    <path d="M4 7h13M14 3l4 4-4 4M20 17H7M10 13l-4 4 4 4" />
  </svg>
);

const IconTrash = () => (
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
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
  </svg>
);

const IconEye = () => (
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
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconX = () => (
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
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export default function OpportunitiesPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  // زر «فتح» في سجل الحركة بيبعت معرّف الفرصة نفسها في ?focus، وبعض الروابط
  // القديمة بتبعت ?leadId. الاتنين بيتقرأوا، والتصفية بتقبل الاتنين.
  const focusId = searchParams.get('focus') ?? searchParams.get('leadId');

  const [status, setStatus] = useState(() => searchParams.get('status') ?? OPEN_FILTER);
  // عرض المخفية: القائمة الافتراضية تخفي ما أخفاه المندوب، والزر بيعرضها لوحده
  // حتى يقدر يرجّعها.
  const [showHidden, setShowHidden] = useState(false);
  const { user } = useAuth();
  const [form, setForm] = useState<OpportunityForm>(emptyForm(''));
  const [errors, setErrors] = useState<OpportunityErrors>({});
  const [showForm, setShowForm] = useState(false);
  const [convertFor, setConvertFor] = useState<Row | null>(null);
  const convertDialog = useRef<HTMLDialogElement>(null);
  const [client, setClient] = useState<ClientForm>({ clientName: '', phone: '' });
  const [clientErrors, setClientErrors] = useState<ClientErrors>({});
  const [rowError, setRowError] = useState<string | null>(null);
  // مودال تاريخ العميل: بيتفتح من زرار «الهيستوري» جنب اسم العميل.
  const [historyFor, setHistoryFor] = useState<{ phone: string; name: string } | null>(null);

  useEffect(() => {
    if (convertFor) convertDialog.current?.showModal();
  }, [convertFor]);

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () =>
      (await api.get('/districts')).data.data as Array<{ id: string; name: string }>,
  });

  // FR-02: the visit date is the registration date, and the server owns what
  // "today" is, so the default comes from the API instead of the device clock.
  const registrationDate = useQuery({
    queryKey: ['registration-date'],
    queryFn: async () =>
      (await api.get('/opportunities/registration-date')).data.data as {
        date: string;
        timezone: string;
      },
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const registrationDay = registrationDate.data?.date ?? localDay();

  const list = useQuery({
    queryKey: ['opportunities', focusId ? 'all' : status, showHidden],
    queryFn: async () => {
      const res = await api.get('/opportunities', {
        params: {
          status: focusId ? 'all' : status,
          ...(focusId ? { focus: focusId } : {}),
          ...(showHidden ? { hidden: 'true' } : {}),
        },
      });
      return res.data.data as { rows: Row[]; total: number; page: number; pages: number };
    },
  });

  // GET /api/opportunities returns the lead but not its offers, so the offer
  // behind each row is resolved from the (unpaginated) offers list.
  const offers = useQuery({
    queryKey: ['offers'],
    queryFn: async () =>
      (await api.get('/offers')).data.data as Array<{ id: string; leadId: string; status: OfferStatus }>,
  });

  // الرد مرتب بالأحدث؛ المرفوض يبقى في قائمته وما يقفلش إنشاء عرض جديد.
  const offerByLead = new Map<string, { id: string }>();
  for (const offer of offers.data ?? []) {
    if (offer.status !== 'rejected' && !offerByLead.has(offer.leadId)) {
      offerByLead.set(offer.leadId, offer);
    }
  }

  const create = useMutation({
    mutationFn: async (values: OpportunityForm) => api.post('/opportunities', values),
    onSuccess: () => {
      setForm(emptyForm(registrationDay));
      setErrors({});
      setShowForm(false);
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const convert = useMutation({
    mutationFn: async () =>
      api.post(`/opportunities/${convertFor?.id}/convert`, {
        clientName: client.clientName.trim(),
        phone: normalizeSaudiPhone(client.phone),
      }),
    onSuccess: () => {
      setConvertFor(null);
      setClient({ clientName: '', phone: '' });
      setClientErrors({});
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const changeStatus = useMutation({
    mutationFn: async (input: { id: string; status: OpportunityStatus }) =>
      api.patch(`/opportunities/${input.id}/status`, { status: input.status }),
    onSuccess: () => {
      setRowError(null);
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setRowError(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/opportunities/${id}`),
    onSuccess: () => {
      setRowError(null);
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setRowError(errorMessage(err)),
  });

  const hide = useMutation({
    mutationFn: async (id: string) => api.patch(`/opportunities/${id}/hide`),
    onSuccess: () => {
      setRowError(null);
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setRowError(errorMessage(err)),
  });

  const handleFormChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const name = e.target.name as keyof OpportunityForm;
    setForm({ ...form, [name]: e.target.value });
    setErrors({ ...errors, [name]: undefined });
  };

  // The form opens on the registration day: a visit is recorded on the day it
  // happened, so that day is the only one the field accepts (T022).
  const openForm = () => {
    setConvertFor(null);
    setErrors({});
    setForm(emptyForm(registrationDate.data?.date ?? localDay()));
    setShowForm(true);
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();

    const parsed = opportunitySchema.safeParse(form);
    if (!parsed.success) {
      const next: OpportunityErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof OpportunityForm;
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }

    // T022: the visit date must be the registration day exactly.
    if (parsed.data.visitDate !== registrationDay) {
      setErrors({ visitDate: visitDateRuleMessage(registrationDay) });
      return;
    }

    setErrors({});
    create.mutate(parsed.data);
  };

  const handleConvert = (e: FormEvent) => {
    e.preventDefault();
    const parsed = clientSchema.safeParse(client);
    if (!parsed.success) {
      const next: ClientErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof ClientForm;
        if (!next[key]) next[key] = issue.message;
      }
      setClientErrors(next);
      return;
    }
    setClientErrors({});
    convert.mutate();
  };

  // The API answers a bad phone with the field it belongs to, so the message
  // lands under the input instead of in a banner at the top.
  const serverField = (convert.error as { response?: { data?: { field?: string } } } | null)
    ?.response?.data?.field;
  const phoneError =
    clientErrors.phone ?? (serverField === 'phone' ? errorMessage(convert.error) : undefined);
  const clientNameError =
    clientErrors.clientName ??
    (serverField === 'clientName' ? errorMessage(convert.error) : undefined);
  const generalConvertError =
    convert.isError && !serverField ? errorMessage(convert.error) : null;

  const openConvert = (row: Row) => {
    setShowForm(false);
    convert.reset();
    setClientErrors({});
    setConvertFor(row);
    setClient({ clientName: row.lead?.clientName ?? row.name, phone: row.lead?.phone ?? '' });
    setRowError(null);
  };

  const handleStatusChange = (row: Row, next: string) => {
    if (next === row.status) return;
    if (next === 'lead') {
      openConvert(row);
    } else if (next === 'opportunity') {
      setRowError(null);
      changeStatus.mutate({ id: row.id, status: next });
    }
  };

  const handleDelete = (row: Row) => {
    const ok = window.confirm(
      `حذف الفرصة «${row.name}»؟ لا يمكن التراجع عن الحذف، وستُحذف بياناتها من القائمة.`
    );
    if (!ok) return;
    setRowError(null);
    remove.mutate(row.id);
  };

  const handleHide = (row: Row) => {
    setRowError(null);
    hide.mutate(row.id);
  };

  const rows = list.data?.rows ?? [];
  const visibleRows = focusId
    ? rows.filter((row) => row.id === focusId || row.lead?.id === focusId)
    : rows;
  const total = focusId ? visibleRows.length : (list.data?.total ?? rows.length);
  const opportunityCount = total === 1 ? 'فرصة واحدة' : total === 2 ? 'فرصتان' : `${total} فرصة`;
  const pageLabel =
    list.data && list.data.pages > 1 ? ` · صفحة ${list.data.page} من ${list.data.pages}` : '';

  const clearFocus = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('leadId');
    setSearchParams(next, { replace: true });
  };

  const clearStatus = () => {
    setStatus(OPEN_FILTER);
    const next = new URLSearchParams(searchParams);
    next.delete('status');
    setSearchParams(next, { replace: true });
  };

  const activeFilters: ActiveFilter[] =
    status !== OPEN_FILTER
      ? [
          {
            key: 'status',
            label: `الحالة: ${
              STATUS_OPTIONS.find((option) => option.value === status)?.label ?? 'كل الحالات'
            }`,
            onClear: clearStatus,
          },
        ]
      : [];

  if (list.isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        <div className="t-header">
          <div className="t-header-text">
            <h1 className="t-title">الفرص</h1>
            <p className="t-sub">
              كل زيارة تُسجل فرصة. لما يطلب العميل سعرًا تتحول لعميل محتمل، ولما تبعت العرض
            تنتقل الفرصة إلى قائمة العروض وتخرج من هنا.
            </p>
          </div>
        </div>

        <div className="t-card">
          <div className="t-card-head">
            <span className="t-skeleton t-skeleton-title" />
          </div>
          <div className="t-table-wrap">
            <table className="t-table">
              <tbody>
                {[0, 1, 2, 3, 4].map((row) => (
                  <tr key={row}>
                    {[0, 1, 2, 3, 4, 5].map((cell) => (
                      <td key={cell}>
                        <span
                          className={`t-skeleton ${
                            cell > 2 ? 't-skeleton-cell-sm' : 't-skeleton-cell'
                          }`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الفرص</h1>
          <p className="t-sub">
            كل زيارة تُسجل فرصة. لما يطلب العميل سعرًا تتحول لعميل محتمل، ولما تبعت العرض
            تنتقل الفرصة إلى قائمة العروض وتخرج من هنا.
          </p>
        </div>
        {!showForm && (
          <div className="t-actions">
            {user?.role === 'rep' && (
              <button type="button" className="t-btn t-btn-primary" onClick={openForm}>
                <IconPlus />
                فرصة جديدة
              </button>
            )}
          </div>
        )}
      </div>

      {showForm && (
        <form className="t-card t-reveal" onSubmit={handleCreate} noValidate>
          <div className="t-card-head">
            <h2 className="t-card-title">فرصة جديدة</h2>
            <span className="t-card-meta">تاريخ الزيارة هو تاريخ التسجيل</span>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {create.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(create.error)}
                </div>
              )}

              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="opp-name">
                    اسم الفرصة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="opp-name"
                    className={`t-input${errors.name ? ' t-input-invalid' : ''}`}
                    name="name"
                    value={form.name}
                    onChange={handleFormChange}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? 'opp-name-error' : undefined}
                    autoFocus
                  />
                  {errors.name && (
                    <span className="t-field-error" id="opp-name-error">
                      {errors.name}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="opp-district">
                    الحي
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <select
                    id="opp-district"
                    className={`t-input${errors.districtId ? ' t-input-invalid' : ''}`}
                    name="districtId"
                    value={form.districtId}
                    onChange={handleFormChange}
                    aria-invalid={Boolean(errors.districtId)}
                    aria-describedby={errors.districtId ? 'opp-district-error' : undefined}
                  >
                    <option value="">اختر الحي</option>
                    {districts.data?.map((district) => (
                      <option key={district.id} value={district.id}>
                        {district.name}
                      </option>
                    ))}
                  </select>
                  {districts.isLoading && <span className="t-hint">جارٍ تحميل الأحياء…</span>}
                  {errors.districtId && (
                    <span className="t-field-error" id="opp-district-error">
                      {errors.districtId}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="opp-visit">
                    تاريخ الزيارة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <DateField
                    id="opp-visit"
                    className={`t-input${errors.visitDate ? ' t-input-invalid' : ''}`}
                    name="visitDate"
                    dir="ltr"
                    min={registrationDay}
                    max={registrationDay}
                    value={form.visitDate}
                    onChange={handleFormChange}
                    aria-invalid={Boolean(errors.visitDate)}
                    aria-describedby={errors.visitDate ? 'opp-visit-error' : 'opp-visit-hint'}
                  />
                  {errors.visitDate ? (
                    <span className="t-field-error" id="opp-visit-error">
                      {errors.visitDate}
                    </span>
                  ) : (
                    <span className="t-hint" id="opp-visit-hint">
                      يُسجَّل بيومه، وهو تاريخ التسجيل نفسه.
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="opp-result">
                    نتيجة الزيارة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="opp-result"
                    className={`t-input${errors.result ? ' t-input-invalid' : ''}`}
                    name="result"
                    value={form.result}
                    onChange={handleFormChange}
                    aria-invalid={Boolean(errors.result)}
                    aria-describedby={errors.result ? 'opp-result-error' : undefined}
                  />
                  {errors.result && (
                    <span className="t-field-error" id="opp-result-error">
                      {errors.result}
                    </span>
                  )}
                </div>

                <div className="t-field t-field-wide">
                  <span className="t-label">المندوب</span>
                  <span className="t-hint" id="opp-rep-hint">
                    {user?.name ?? '—'} — يُسجَّل من الجلسة ولا يُكتب هنا.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={() => setShowForm(false)}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={create.isPending}>
              {create.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
            </button>
          </div>
        </form>
      )}

      {convertFor && (
        <dialog className="t-native-dialog" ref={convertDialog} aria-labelledby="convert-title"
          onCancel={(event) => {
            event.preventDefault();
            if (!convert.isPending) setConvertFor(null);
          }}>
          <form className="t-modal" onSubmit={handleConvert}>
            <div className="t-modal-head">
              <h2 className="t-modal-title" id="convert-title">تحويل إلى عميل محتمل — {convertFor.name}</h2>
            </div>

            <div className="t-modal-body">
              <div className="t-stack">
                {generalConvertError && (
                  <div className="t-alert" role="alert">
                    {generalConvertError}
                  </div>
                )}

                <div className="t-form-grid">
                  <div className="t-field">
                    <label className="t-label" htmlFor="convert-client">
                      اسم العميل
                      <span className="t-required" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <input
                      id="convert-client"
                      className={`t-input${clientNameError ? ' t-input-invalid' : ''}`}
                      value={client.clientName}
                      onChange={(e) => {
                        setClient({ ...client, clientName: e.target.value });
                        setClientErrors((prev) => ({ ...prev, clientName: undefined }));
                      }}
                      aria-invalid={Boolean(clientNameError)}
                      aria-describedby={clientNameError ? 'convert-client-error' : undefined}
                      required
                    />
                    {clientNameError && (
                      <span className="t-field-error" id="convert-client-error">
                        {clientNameError}
                      </span>
                    )}
                  </div>

                  <div className="t-field">
                    <label className="t-label" htmlFor="convert-phone">
                      جوال العميل
                      <span className="t-required" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <input
                      id="convert-phone"
                      className={`t-input${phoneError ? ' t-input-invalid' : ''}`}
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      minLength={9}
                      value={client.phone}
                      onChange={(e) => {
                        setClient({ ...client, phone: e.target.value });
                        setClientErrors((prev) => ({ ...prev, phone: undefined }));
                      }}
                      aria-invalid={Boolean(phoneError)}
                      aria-describedby={phoneError ? 'convert-phone-error' : undefined}
                      required
                    />
                    {phoneError && (
                      <span className="t-field-error" id="convert-phone-error">
                        {phoneError}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="t-modal-foot">
              <button type="button" className="t-btn t-btn-ghost" disabled={convert.isPending} onClick={() => setConvertFor(null)}>
                <IconX />
                إلغاء
              </button>
              <button type="submit" className="t-btn t-btn-primary" disabled={convert.isPending}>
                {convert.isPending ? 'جارٍ التحويل…' : 'تحويل'}
              </button>
            </div>
          </form>
        </dialog>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة الفرص</h2>
          <div className="t-actions">
            <span className="t-card-meta">
              {opportunityCount}
              {pageLabel}
            </span>
            <button
              type="button"
              className="t-btn t-btn-sm"
              aria-pressed={showHidden}
              onClick={() => setShowHidden((value) => !value)}
            >
              <IconEye />
              {showHidden ? 'الفرص الظاهرة' : 'الفرص المخفية'}
            </button>
          </div>
        </div>

        <div className="t-card-body">
          <FilterBar active={activeFilters} onClearAll={status !== OPEN_FILTER ? clearStatus : undefined}>
            <div className="t-field">
              <label className="t-label" htmlFor="opp-status-filter">
                الحالة
              </label>
              <select
                id="opp-status-filter"
                className="t-input"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  const next = new URLSearchParams(searchParams);
                  if (e.target.value && e.target.value !== OPEN_FILTER) {
                    next.set('status', e.target.value);
                  } else {
                    next.delete('status');
                  }
                  setSearchParams(next, { replace: true });
                }}
              >
                <option value={OPEN_FILTER}>الفرص المفتوحة</option>
                <option value="all">كل الحالات</option>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </FilterBar>
        </div>

        {focusId && (
          <div className="t-card-body" style={{ paddingBlockEnd: 0 }}>
            <p className="t-hint">
              تعرض القائمة فرصة العميل المحدد من صفحة العرض.
              <button
                type="button"
                className="t-btn t-btn-sm"
                style={{ marginInlineStart: 8 }}
                onClick={clearFocus}
              >
                عرض كل الفرص
              </button>
            </p>
          </div>
        )}

        {list.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(list.error)}
            </div>
          </div>
        )}

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {!list.isError && visibleRows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">
              {showHidden ? 'لا توجد فرص مخفية' : 'لا توجد فرص مطابقة'}
            </div>
            <div>
              {showHidden
                ? 'كل الفرص ظاهرة. زر «إخفاء» في أي صف ينقل الفرصة إلى هنا.'
                : 'سجّل زيارة كفرصة، أو غيّر التصفية لعرض حالات أخرى.'}
            </div>
            <div className="t-empty-action">
              <button type="button" className="t-btn" onClick={openForm}>
                <IconPlus />
                فرصة جديدة
              </button>
            </div>
          </div>
        ) : (
          !list.isError && (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th scope="col">الفرصة</th>
                    <th scope="col">الحي</th>
                    <th scope="col">تاريخ الزيارة</th>
                    <th scope="col">النتيجة</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const savingStatus =
                      changeStatus.isPending && changeStatus.variables?.id === row.id;
                    const deleting = remove.isPending && remove.variables === row.id;
                    const hiding = hide.isPending && hide.variables === row.id;
                    const linkedOffer = row.lead ? offerByLead.get(row.lead.id) : undefined;

                    return (
                      <tr key={row.id}>
                        <td className="t-cell-name" data-label="الفرصة">
                          <div>
                            {row.name}
                            {row.hidden && <span className="t-badge t-badge-late">مخفية</span>}
                            {row.customerRejectedBefore && (
                              <span className="t-badge t-badge-late">رفض سابق</span>
                            )}
                            {row.lead && row.lead.clientName !== row.name && (
                              <div className="t-hint">{row.lead.clientName}</div>
                            )}
                            {/* بيانات العميل تفضل ظاهرة حتى لما الفرصة ترجع «فرصة»
                                بعد رفض عرضها، عشان ما تبانش كأنها عميل جديد. */}
                            {row.lead?.phone && (
                              <div className="t-hint" dir="ltr">
                                {row.lead.phone}
                              </div>
                            )}
                            {row.lead && (
                              <button
                                type="button"
                                className="t-btn t-btn-sm t-btn-ghost"
                                onClick={() =>
                                  setHistoryFor({
                                    phone: row.lead!.phone,
                                    name: row.lead!.clientName,
                                  })
                                }
                                aria-label={`هيستوري العميل ${row.lead.clientName}`}
                              >
                                الهيستوري
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="t-cell-meta" data-label="الحي">
                          {row.district?.name}
                        </td>
                        <td className="t-cell-date" data-label="تاريخ الزيارة">
                          {formatDate(row.visitDate)}
                        </td>
                        <td className="t-cell-meta" data-label="النتيجة">
                          {row.result}
                        </td>
                        <td className="t-cell-status" data-label="الحالة">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="t-cell-actions">
                          <div className="t-row-actions">
                            {/* تغيير الحالة حركة مندوب؛ المدير بيشوف الحالة نص
                                للقراءة بدل قائمة بتضرب 403. */}
                            {user?.role === 'rep' && ['opportunity', 'lead'].includes(row.status) ? (
                              <select
                                className="t-input"
                                style={{ maxWidth: 150, minHeight: 36 }}
                                value={row.status}
                                onChange={(e) => handleStatusChange(row, e.target.value)}
                                disabled={savingStatus || deleting}
                                aria-label={`حالة فرصة ${row.name}`}
                              >
                                {STATUS_OPTIONS.filter((option) => option.value === 'opportunity' || option.value === 'lead').map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            ) : null}
                            {user?.role === 'rep' && (row.status === 'opportunity' || (row.status === 'lead' && !row.lead)) && (
                              <button
                                type="button"
                                className="t-btn t-btn-sm"
                                onClick={() => openConvert(row)}
                                aria-label={`تحويل فرصة ${row.name} إلى عميل محتمل`}
                              >
                                <IconConvert />
                                تحويل
                              </button>
                            )}
                            {row.lead && (linkedOffer ? OFFER_STATUSES.includes(row.status) : row.status === 'lead') && (
                              <Link
                                className="t-btn t-btn-sm"
                                to={
                                  linkedOffer
                                    ? `/offers/${linkedOffer.id}`
                                    : `/offers?opportunityId=${row.id}`
                                }
                                aria-label={
                                  linkedOffer
                                    ? `فتح عرض ${row.name}`
                                    : `إنشاء عرض لفرصة ${row.name}`
                                }
                              >
                                {linkedOffer ? 'العرض' : 'عرض جديد'}
                              </Link>
                            )}
                            {user?.role === 'rep' && (
                            <button
                              type="button"
                              className="t-btn t-btn-sm"
                              onClick={() => handleHide(row)}
                              disabled={hiding || deleting || savingStatus}
                              aria-label={`${row.hidden ? 'إظهار' : 'إخفاء'} فرصة ${row.name}`}
                            >
                              <IconEye />
                              {hiding ? 'جارٍ…' : row.hidden ? 'إظهار' : 'إخفاء'}
                            </button>
                            )}
                            {user?.role === 'rep' && (
                            <button
                              type="button"
                              className="t-btn t-btn-danger t-btn-sm"
                              onClick={() => handleDelete(row)}
                              disabled={deleting || savingStatus}
                              aria-label={`حذف فرصة ${row.name}`}
                            >
                              <IconTrash />
                              {deleting ? 'جارٍ الحذف…' : 'حذف'}
                            </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      <p className="t-hint">لا يصبح العميل محتملًا إلا عند طلبه سعرًا؛ عندها فقط يُسجل اسمه وجواله.</p>

      {historyFor && (
        <CustomerHistoryModal
          phone={historyFor.phone}
          name={historyFor.name}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  );
}
