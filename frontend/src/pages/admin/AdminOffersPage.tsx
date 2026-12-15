import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, errorMessage, type OfferStatus } from '../../lib/api';
import { formatDate, formatMoney } from '../../lib/format';
import FilterBar from '../../components/FilterBar';
import '../../styles/toham.css';

type OfferRow = {
  id: string;
  offerNo: string;
  amount: string;
  offerDate: string;
  sentAt: string | null;
  status: OfferStatus;
  hidden: boolean;
  lead: {
    id: string;
    clientName: string;
    repId: string;
    opportunity?: { id: string; name: string } | null;
  };
};

const STATUS_LABELS: Record<OfferStatus, string> = {
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

const badgeClass = (status: OfferStatus): string => {
  if (status === 'approved') return 't-badge t-badge-done';
  if (status === 'rejected') return 't-badge t-badge-late';
  if (status === 'draft') return 't-badge t-badge-brand';
  return 't-badge t-badge-upcoming';
};

/**
 * عروض كل المناديب — شاشة إدارة لا شاشة مندوب.
 *
 * المدير يرى عرض أي مندوب ويستطيع أن يتصرف عليه: يخفيه أو يحذفه، وكل فعل يقع
 * باسمه في سجل الحركة، فيُعرف مَن فعل ماذا ولا يضيع شيء.
 */
export default function AdminOffersPage(): JSX.Element {
  const queryClient = useQueryClient();
  const [repFilter, setRepFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const offers = useQuery({
    queryKey: ['admin-offers', showHidden],
    queryFn: async () => {
      const res = await api.get(`/offers?hidden=${showHidden ? 'all' : 'false'}`);
      return res.data.data as OfferRow[];
    },
  });

  const reps = useQuery({
    queryKey: ['reps'],
    queryFn: async () => {
      const res = await api.get('/reps');
      return res.data.data as { reps: Array<{ id: string; name: string }> };
    },
  });

  const hide = useMutation({
    mutationFn: async (offerId: string) => {
      const res = await api.patch(`/offers/${offerId}/hide`);
      return res.data.data as { hidden: boolean };
    },
    onSuccess: () => {
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-offers'] });
    },
    onError: (error) => setRowError(errorMessage(error)),
  });

  const remove = useMutation({
    mutationFn: async (offerId: string) => {
      const res = await api.delete(`/offers/${offerId}`);
      return res.data.data as { id: string };
    },
    onSuccess: () => {
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-offers'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (error) => setRowError(errorMessage(error)),
  });

  const repName = useMemo(() => {
    const map = new Map<string, string>();
    for (const rep of reps.data?.reps ?? []) map.set(rep.id, rep.name);
    return map;
  }, [reps.data]);

  const all = offers.data ?? [];
  const rows = all.filter(
    (row) =>
      (repFilter === '' || row.lead.repId === repFilter) &&
      (statusFilter === '' || row.status === statusFilter)
  );

  const activeFilters = [
    ...(repFilter
      ? [{ key: 'rep', label: `المندوب: ${repName.get(repFilter) ?? ''}`, onClear: () => setRepFilter('') }]
      : []),
    ...(statusFilter
      ? [
          {
            key: 'status',
            label: `الحالة: ${STATUS_LABELS[statusFilter as OfferStatus] ?? statusFilter}`,
            onClear: () => setStatusFilter(''),
          },
        ]
      : []),
  ];

  const deleteOffer = (row: OfferRow): void => {
    const ok = window.confirm(
      `حذف عرض ${row.offerNo} للعميل «${row.lead.clientName}»؟ يُحذف العرض مع متابعاته ودفعاته، وتعود الفرصة إلى قائمة الفرص إن لم يبقَ لها عرض آخر. العرض الذي عليه دفعات لا يُحذف.`
    );
    if (!ok) return;
    setRowError(null);
    remove.mutate(row.id);
  };

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">العروض</h1>
          <p className="t-sub">
            كل عروض المناديب في مكان واحد. أي إجراء تتخذه هنا يُسجَّل باسمك في سجل الحركة، فتعرف
            أنت ومَن بعدك مَن فعل ماذا، ولا يضيع شيء.
          </p>
        </div>
      </div>

      {rowError && (
        <div className="t-alert" role="alert">
          {rowError}
        </div>
      )}

      <FilterBar active={activeFilters} onClearAll={() => {
        setRepFilter('');
        setStatusFilter('');
      }}>
        <div className="t-field">
          <label className="t-label" htmlFor="offers-rep">
            المندوب
          </label>
          <select
            id="offers-rep"
            className="t-input"
            value={repFilter}
            onChange={(event) => setRepFilter(event.target.value)}
          >
            <option value="">كل المناديب</option>
            {(reps.data?.reps ?? []).map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        </div>
        <div className="t-field">
          <label className="t-label" htmlFor="offers-status">
            الحالة
          </label>
          <select
            id="offers-status"
            className="t-input"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="t-field">
          <button
            type="button"
            className="t-btn"
            aria-pressed={showHidden}
            onClick={() => setShowHidden((value) => !value)}
          >
            {showHidden ? 'إخفاء المخفي من القائمة' : 'إظهار المخفي أيضًا'}
          </button>
        </div>
      </FilterBar>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة العروض</h2>
          <span className="t-card-meta">{rows.length} عرض</span>
        </div>

        {offers.isLoading ? (
          <div className="t-empty">جارٍ التحميل…</div>
        ) : offers.isError ? (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(offers.error)}
            </div>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا عروض مطابقة</div>
            <div>غيّر الفلترة، أو انتظر أول عرض من مندوب.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العرض</th>
                  <th scope="col">العميل</th>
                  <th scope="col">المندوب</th>
                  <th scope="col">المبلغ</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">التاريخ</th>
                  <th scope="col">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="العرض">
                      {row.offerNo}
                      {row.hidden && <span className="t-badge t-badge-late">مخفي</span>}
                    </td>
                    <td className="t-cell-muted" data-label="العميل">
                      {row.lead.clientName}
                      {row.lead.opportunity && <div className="t-hint">{row.lead.opportunity.name}</div>}
                    </td>
                    <td className="t-cell-muted" data-label="المندوب">
                      {repName.get(row.lead.repId) ?? '—'}
                    </td>
                    <td className="t-cell-amount" data-label="المبلغ">
                      {formatMoney(row.amount)}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <span className={badgeClass(row.status)}>{STATUS_LABELS[row.status]}</span>
                    </td>
                    <td className="t-cell-date" data-label="التاريخ">
                      {formatDate(row.sentAt ?? row.offerDate)}
                    </td>
                    <td className="t-cell-actions">
                      <div className="t-row-actions">
                        <Link className="t-btn t-btn-sm" to={`/offers/${row.id}`}>
                          فتح
                        </Link>
                        <button
                          type="button"
                          className="t-btn t-btn-ghost t-btn-sm"
                          onClick={() => {
                            setRowError(null);
                            hide.mutate(row.id);
                          }}
                          disabled={hide.isPending && hide.variables === row.id}
                        >
                          {row.hidden ? 'إظهار' : 'إخفاء'}
                        </button>
                        <button
                          type="button"
                          className="t-btn t-btn-danger t-btn-sm"
                          onClick={() => deleteOffer(row)}
                          disabled={remove.isPending && remove.variables === row.id}
                        >
                          {remove.isPending && remove.variables === row.id ? 'جارٍ الحذف…' : 'حذف'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
