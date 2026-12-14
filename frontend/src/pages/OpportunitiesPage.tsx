import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, type OpportunityStatus } from '../lib/api';
import StatusBadge from '../components/StatusBadge';
import '../styles/toham.css';

type Row = {
  id: string;
  name: string;
  visitDate: string;
  result: string;
  status: OpportunityStatus;
  district: { name: string };
  lead: { id: string; clientName: string } | null;
};

type OpportunityForm = {
  name: string;
  districtId: string;
  result: string;
  visitDate: string;
};

type ClientForm = {
  clientName: string;
  phone: string;
};

const STATUS_OPTIONS: Array<{ value: OpportunityStatus; label: string }> = [
  { value: 'opportunity', label: 'فرصة' },
  { value: 'lead', label: 'عميل محتمل' },
  { value: 'offer_sent', label: 'عرض مُرسل' },
  { value: 'approved', label: 'معتمد' },
  { value: 'rejected', label: 'مرفوض' },
];

const emptyForm = (): OpportunityForm => ({
  name: '',
  districtId: '',
  result: '',
  visitDate: '',
});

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
  const focusLeadId = searchParams.get('leadId');

  const [status, setStatus] = useState('all');
  const [form, setForm] = useState<OpportunityForm>(emptyForm());
  const [showForm, setShowForm] = useState(false);
  const [convertFor, setConvertFor] = useState<Row | null>(null);
  const [client, setClient] = useState<ClientForm>({ clientName: '', phone: '' });
  const [rowError, setRowError] = useState<string | null>(null);

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () =>
      (await api.get('/districts')).data.data as Array<{ id: string; name: string }>,
  });

  const list = useQuery({
    queryKey: ['opportunities', focusLeadId ? 'all' : status],
    queryFn: async () => {
      const res = await api.get('/opportunities', {
        params: { status: focusLeadId ? 'all' : status },
      });
      return res.data.data as { rows: Row[]; total: number; page: number; pages: number };
    },
  });

  // GET /api/opportunities returns the lead but not its offers, so the offer
  // behind each row is resolved from the (unpaginated) offers list.
  const offers = useQuery({
    queryKey: ['offers'],
    queryFn: async () =>
      (await api.get('/offers')).data.data as Array<{ id: string; leadId: string }>,
  });

  const offerByLead = new Map((offers.data ?? []).map((offer) => [offer.leadId, offer]));

  const create = useMutation({
    mutationFn: async () => api.post('/opportunities', form),
    onSuccess: () => {
      setForm(emptyForm());
      setShowForm(false);
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const convert = useMutation({
    mutationFn: async () => api.post(`/opportunities/${convertFor?.id}/convert`, client),
    onSuccess: () => {
      setConvertFor(null);
      setClient({ clientName: '', phone: '' });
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

  const handleFormChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  const handleConvert = (e: FormEvent) => {
    e.preventDefault();
    convert.mutate();
  };

  const openConvert = (row: Row) => {
    setShowForm(false);
    setConvertFor(row);
    setClient({ clientName: row.name, phone: '' });
    setRowError(null);
  };

  const handleStatusChange = (row: Row, next: string) => {
    setRowError(null);
    changeStatus.mutate({ id: row.id, status: next as OpportunityStatus });
  };

  const handleDelete = (row: Row) => {
    const ok = window.confirm(
      `حذف الفرصة «${row.name}»؟ لا يمكن التراجع عن الحذف، وستُحذف بياناتها من القائمة.`
    );
    if (!ok) return;
    setRowError(null);
    remove.mutate(row.id);
  };

  const rows = list.data?.rows ?? [];
  const visibleRows = focusLeadId ? rows.filter((row) => row.lead?.id === focusLeadId) : rows;
  const total = focusLeadId ? visibleRows.length : (list.data?.total ?? rows.length);
  const opportunityCount = total === 1 ? 'فرصة واحدة' : total === 2 ? 'فرصتان' : `${total} فرصة`;
  const pageLabel =
    list.data && list.data.pages > 1 ? ` · صفحة ${list.data.page} من ${list.data.pages}` : '';

  const clearFocus = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('leadId');
    setSearchParams(next, { replace: true });
  };

  if (list.isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        <div className="t-header">
          <div className="t-header-text">
            <h1 className="t-title">الفرص</h1>
            <p className="t-sub">
              كل زيارة تُسجل فرصة. الفرصة تبقى فرصة حتى يطلب العميل سعرًا، فتصبح عميلًا محتملًا.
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
            كل زيارة تُسجل فرصة. الفرصة تبقى فرصة حتى يطلب العميل سعرًا، فتصبح عميلًا محتملًا.
          </p>
        </div>
        {!showForm && (
          <div className="t-actions">
            <button
              type="button"
              className="t-btn t-btn-primary"
              onClick={() => {
                setShowForm(true);
                setConvertFor(null);
              }}
            >
              <IconPlus />
              فرصة جديدة
            </button>
          </div>
        )}
      </div>

      {showForm && (
        <form className="t-card t-reveal" onSubmit={handleCreate}>
          <div className="t-card-head">
            <h2 className="t-card-title">فرصة جديدة</h2>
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
                    className="t-input"
                    name="name"
                    value={form.name}
                    onChange={handleFormChange}
                    required
                    autoFocus
                  />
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
                    className="t-input"
                    name="districtId"
                    value={form.districtId}
                    onChange={handleFormChange}
                    required
                  >
                    <option value="">اختر الحي</option>
                    {districts.data?.map((district) => (
                      <option key={district.id} value={district.id}>
                        {district.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="opp-visit">
                    تاريخ الزيارة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="opp-visit"
                    className="t-input"
                    name="visitDate"
                    type="date"
                    dir="ltr"
                    value={form.visitDate}
                    onChange={handleFormChange}
                    required
                  />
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
                    className="t-input"
                    name="result"
                    value={form.result}
                    onChange={handleFormChange}
                    required
                  />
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
        <form className="t-card t-reveal" onSubmit={handleConvert}>
          <div className="t-card-head">
            <h2 className="t-card-title">تحويل إلى عميل محتمل — {convertFor.name}</h2>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {convert.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(convert.error)}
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
                    className="t-input"
                    value={client.clientName}
                    onChange={(e) => setClient({ ...client, clientName: e.target.value })}
                    required
                  />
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
                    className="t-input"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    minLength={9}
                    value={client.phone}
                    onChange={(e) => setClient({ ...client, phone: e.target.value })}
                    required
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={() => setConvertFor(null)}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={convert.isPending}>
              {convert.isPending ? 'جارٍ التحويل…' : 'تحويل'}
            </button>
          </div>
        </form>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة الفرص</h2>
          <span className="t-card-meta">
            {opportunityCount}
            {pageLabel}
          </span>
        </div>

        <div className="t-card-body">
          <div className="t-field" style={{ maxWidth: 280 }}>
            <label className="t-label" htmlFor="opp-status-filter">
              تصفية بالحالة
            </label>
            <select
              id="opp-status-filter"
              className="t-input"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">كل الحالات</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {focusLeadId && (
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
            <div className="t-empty-title">لا توجد فرص مطابقة</div>
            <div>سجّل زيارة كفرصة، أو غيّر التصفية لعرض حالات أخرى.</div>
            <div className="t-empty-action">
              <button type="button" className="t-btn" onClick={() => setShowForm(true)}>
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
                    <th>الفرصة</th>
                    <th>الحي</th>
                    <th>تاريخ الزيارة</th>
                    <th>النتيجة</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>{' '}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const savingStatus =
                      changeStatus.isPending && changeStatus.variables?.id === row.id;
                    const deleting = remove.isPending && remove.variables === row.id;
                    const linkedOffer = row.lead ? offerByLead.get(row.lead.id) : undefined;

                    return (
                      <tr key={row.id}>
                        <td className="t-cell-strong" data-label="الفرصة">
                          <div>
                            {row.name}
                            {row.lead && <div className="t-hint">{row.lead.clientName}</div>}
                          </div>
                        </td>
                        <td className="t-cell-muted" data-label="الحي">
                          {row.district?.name}
                        </td>
                        <td className="t-cell-muted t-cell-nowrap" data-label="تاريخ الزيارة">
                          {formatDate(row.visitDate)}
                        </td>
                        <td className="t-cell-muted t-cell-block" data-label="النتيجة">
                          {row.result}
                        </td>
                        <td data-label="الحالة">
                          <StatusBadge status={row.status} />
                        </td>
                        <td>
                          <div className="t-row-actions">
                            <select
                              className="t-input"
                              value={row.status}
                              onChange={(e) => handleStatusChange(row, e.target.value)}
                              disabled={savingStatus || deleting}
                              aria-label={`حالة فرصة ${row.name}`}
                            >
                              {STATUS_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            {row.status === 'opportunity' && (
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
                            {row.lead && OFFER_STATUSES.includes(row.status) && (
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
                                العرض
                              </Link>
                            )}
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
    </div>
  );
}
