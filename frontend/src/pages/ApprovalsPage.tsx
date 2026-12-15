import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { formatMoney } from '../lib/format';
import DateField from '../components/DateField';
import FilterBar, { type ActiveFilter } from '../components/FilterBar';
import '../styles/toham.css';

type ApprovalStatus = 'awaiting_first' | 'first_paid' | 'collecting' | 'complete';

type ApprovalRow = {
  id: string;
  offerId: string;
  offerNo: string;
  clientName: string;
  opportunityName: string | null;
  phone: string;
  districtId: string;
  districtName: string;
  approvedAmount: number;
  approvedAt: string;
  installmentsCount: number;
  paymentsCount: number;
  collected: number;
  remaining: number;
  status: ApprovalStatus;
};

type ApprovalSummary = {
  count: number;
  approvedTotal: number;
  collectedTotal: number;
  remainingTotal: number;
};

type District = { id: string; name: string };

const STATUS_LABELS: Record<ApprovalStatus, string> = {
  awaiting_first: 'بانتظار الدفعة الأولى',
  first_paid: 'دفعة أولى',
  collecting: 'قيد التحصيل',
  complete: 'مكتمل',
};

// The label always carries the status; the tint only reinforces it.
const STATUS_TONE: Record<ApprovalStatus, string> = {
  awaiting_first: 't-badge',
  first_paid: 't-badge t-badge-upcoming',
  collecting: 't-badge t-badge-upcoming',
  complete: 't-badge t-badge-done',
};

const money = formatMoney;

const formatDay = (value: string | null | undefined) => {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
};

const projectCount = (n: number) =>
  n === 0 ? 'لا مشاريع' : n === 1 ? 'مشروع واحد' : n === 2 ? 'مشروعان' : `${n} مشاريع`;

const IconExport = () => (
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
    <path d="M12 3v12M8 11l4 4 4-4M4 19h16" />
  </svg>
);

function downloadCsv(rows: ApprovalRow[]) {
  const header = [
    'الفرصة',
    'العرض',
    'المبلغ المعتمد',
    'تاريخ التعميد',
    'الدفعات',
    'المحصّل',
    'المتبقي',
    'الحالة',
  ];
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = rows.map((row) =>
    [
      row.opportunityName ?? row.clientName,
      row.offerNo,
      money(row.approvedAmount),
      formatDay(row.approvedAt),
      `${row.paymentsCount} من ${row.installmentsCount}`,
      money(row.collected),
      money(row.remaining),
      STATUS_LABELS[row.status],
    ]
      .map(cell)
      .join(',')
  );
  const csv = `\uFEFF${header.map(cell).join(',')}\r\n${lines.join('\r\n')}\r\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `المشاريع-المعتمدة-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const districtId = searchParams.get('districtId') ?? '';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAmount, setDraftAmount] = useState('');
  const [draftReason, setDraftReason] = useState('');

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  // الترقيم على الخادم، والملخص بيغطي كل الصفوف المطابقة مش الصفحة.
  const [page, setPage] = useState(1);

  // أي تغيير في الفلاتر بيرجّع للصفحة الأولى، عشان ما نفضلش على صفحة فاضية.
  useEffect(() => {
    setPage(1);
  }, [from, to, districtId]);
  const approvals = useQuery({
    queryKey: ['approvals', from, to, districtId, page],
    queryFn: async () =>
      (
        await api.get('/approvals', {
          params: { from, to, districtId, page, pageSize: 50 },
        })
      ).data.data as {
        rows: ApprovalRow[];
        summary: ApprovalSummary;
        pages?: number;
        total?: number;
      },
  });

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () => (await api.get('/districts')).data.data as District[],
  });

  const editAmount = useMutation({
    mutationFn: async (input: { offerId: string; approvedAmount: string; reason: string }) =>
      api.patch(`/offers/${input.offerId}/approval`, {
        approvedAmount: input.approvedAmount,
        reason: input.reason,
      }),
    onSuccess: () => {
      setEditingId(null);
      setDraftAmount('');
      setDraftReason('');
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const rows = approvals.data?.rows ?? [];
  const totalPages = approvals.data?.pages ?? 1;
  const summary = approvals.data?.summary ?? {
    count: 0,
    approvedTotal: 0,
    collectedTotal: 0,
    remainingTotal: 0,
  };
  const hasFilters = Boolean(from || to || districtId);

  const clearFilters = () => setSearchParams(new URLSearchParams(), { replace: true });

  const activeFilters: ActiveFilter[] = [];
  if (from) activeFilters.push({ key: 'from', label: `من: ${formatDay(from)}`, onClear: () => setParam('from', '') });
  if (to) activeFilters.push({ key: 'to', label: `إلى: ${formatDay(to)}`, onClear: () => setParam('to', '') });
  if (districtId)
    activeFilters.push({
      key: 'districtId',
      label: `الحي: ${districts.data?.find((d) => d.id === districtId)?.name ?? '—'}`,
      onClear: () => setParam('districtId', ''),
    });

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">المشاريع المعتمدة</h1>
          <p className="t-sub">
            العروض التي تحوّلت إلى تعميد، بتاريخ تعميدها ومبلغها المعتمد وما حُصّل منها. المبلغ المعتمد
            يُعدَّل يدويًا عند الحاجة، وكل تعديل يُسجل في سجل التدقيق.
          </p>
        </div>
        <div className="t-actions">
          <button
            type="button"
            className="t-btn t-btn-ghost"
            onClick={() => downloadCsv(rows)}
            disabled={rows.length === 0}
          >
            <IconExport />
            تصدير Excel (CSV)
          </button>
        </div>
      </div>

      <div className="t-kpi-grid t-kpi-grid--auto">
        {[
          {
            label: 'عدد المشاريع المعتمدة',
            value: <span className="t-cell-num">{summary.count}</span>,
            unit: '',
          },
          {
            label: 'إجمالي المعتمد',
            value: <span className="t-cell-num">{money(summary.approvedTotal)}</span>,
            unit: 'ر.س',
          },
          {
            label: 'محصّل',
            value: <span className="t-cell-num">{money(summary.collectedTotal)}</span>,
            unit: 'ر.س',
          },
          {
            label: 'متبقّي',
            value: <span className="t-cell-num">{money(summary.remainingTotal)}</span>,
            unit: 'ر.س',
          },
        ].map((item) => (
          <div key={item.label} className="t-card t-kpi">
            <div className="t-label">{item.label}</div>
            <div
              style={{
                fontSize: 'var(--text-24)',
                fontWeight: 'var(--weight-heavy)',
                lineHeight: 1.3,
              }}
            >
              {item.value}
              {item.unit ? <small> {item.unit}</small> : null}
            </div>
          </div>
        ))}
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة المشاريع</h2>
          <span className="t-card-meta">{projectCount(rows.length)}</span>
        </div>

        <div className="t-card-body">
          <FilterBar active={activeFilters} onClearAll={hasFilters ? clearFilters : undefined}>
            <div className="t-field">
              <label className="t-label" htmlFor="approval-from">
                من تاريخ
              </label>
              <DateField
                id="approval-from"
                className="t-input"
                dir="ltr"
                value={from}
                onChange={(event) => setParam('from', event.target.value)}
              />
            </div>
            <div className="t-field">
              <label className="t-label" htmlFor="approval-to">
                إلى تاريخ
              </label>
              <DateField
                id="approval-to"
                className="t-input"
                dir="ltr"
                value={to}
                onChange={(event) => setParam('to', event.target.value)}
              />
            </div>
            <div className="t-field">
              <label className="t-label" htmlFor="approval-district">
                الحي
              </label>
              <select
                id="approval-district"
                className="t-input"
                value={districtId}
                onChange={(event) => setParam('districtId', event.target.value)}
              >
                <option value="">كل الأحياء</option>
                {districts.data?.map((district) => (
                  <option key={district.id} value={district.id}>
                    {district.name}
                  </option>
                ))}
              </select>
            </div>
          </FilterBar>
        </div>

        {approvals.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(approvals.error)}
            </div>
          </div>
        )}

        {!approvals.isError && rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">
              {hasFilters ? 'لا توجد مشاريع معتمدة في هذه الفترة' : 'لا توجد مشاريع معتمدة بعد'}
            </div>
            <div>
              {hasFilters
                ? 'غيّر الفترة أو الحي لعرض مشاريع أخرى.'
                : 'العرض ينتقل إلى هنا بتاريخ تعميده عند تسجيل قرار التعميد من صفحته.'}
            </div>
          </div>
        ) : (
          !approvals.isError && (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th scope="col">الفرصة</th>
                    <th scope="col">العرض</th>
                    <th scope="col">المبلغ المعتمد</th>
                    <th scope="col">تاريخ التعميد</th>
                    <th scope="col">الدفعات</th>
                    <th scope="col" className="t-col-status">الحالة</th>
                    <th scope="col" className="t-col-actions">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const editing = editingId === row.id;
                    return (
                      <tr key={row.id}>
                        <td className="t-cell-name" data-label="الفرصة">
                          {row.opportunityName ?? row.clientName}
                          <div className="t-hint">{row.clientName} · {row.districtName}</div>
                        </td>
                        <td className="t-cell-meta t-cell-hide-phone" data-label="العرض">
                          <span dir="ltr">{row.offerNo}</span>
                        </td>
                        <td className="t-cell-amount t-cell-nowrap" data-label="المبلغ المعتمد">
                          {editing ? (
                            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                              <input
                                className="t-input"
                                dir="ltr"
                                inputMode="decimal"
                                value={draftAmount}
                                onChange={(event) => setDraftAmount(event.target.value)}
                                aria-label={`المبلغ المعتمد لـ${row.opportunityName ?? row.clientName}`}
                                style={{ maxWidth: 130 }}
                              />
                              <input
                                className="t-input"
                                value={draftReason}
                                onChange={(event) => setDraftReason(event.target.value)}
                                placeholder="سبب التعديل (إلزامي)"
                                aria-label={`سبب تعديل المبلغ المعتمد لـ${row.opportunityName ?? row.clientName}`}
                                style={{ maxWidth: 200 }}
                              />
                              <button
                                type="button"
                                className="t-btn t-btn-accent t-btn-sm"
                                disabled={editAmount.isPending || draftReason.trim().length < 3}
                                onClick={() =>
                                  editAmount.mutate({
                                    offerId: row.offerId,
                                    approvedAmount: draftAmount,
                                    reason: draftReason.trim(),
                                  })
                                }
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                className="t-btn t-btn-ghost t-btn-sm"
                                onClick={() => {
                                  setEditingId(null);
                                  setDraftAmount('');
                                }}
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <span className="t-cell-nowrap">{money(row.approvedAmount)} ر.س</span>
                          )}
                        </td>
                        <td className="t-cell-date" data-label="تاريخ التعميد">
                          {formatDay(row.approvedAt)}
                        </td>
                        <td className="t-cell-meta" data-label="الدفعات">
                          {row.paymentsCount} من {row.installmentsCount}
                        </td>
                        <td className="t-cell-status" data-label="الحالة">
                          <span className={STATUS_TONE[row.status]}>{STATUS_LABELS[row.status]}</span>
                        </td>
                        <td className="t-cell-actions" data-label="إجراءات">
                          <div className="t-row-actions">
                            <Link className="t-btn t-btn-sm" to={`/offers/${row.offerId}`}>
                              فتح المشروع
                            </Link>
                            <button
                              type="button"
                              className="t-btn t-btn-sm"
                              onClick={() => {
                                setEditingId(row.id);
                                setDraftAmount(String(row.approvedAmount));
                                setDraftReason('');
                              }}
                            >
                              تعديل المبلغ
                            </button>
                            <Link className="t-btn t-btn-sm" to={`/offers/${row.offerId}`}>
                              تسجيل دفعة
                            </Link>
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

        {totalPages > 1 && (
          <div className="t-pager" role="navigation" aria-label="صفحات التعميدات">
            <button
              type="button"
              className="t-btn t-btn-sm"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1}
            >
              السابق
            </button>
            <span className="t-hint">
              صفحة {page} من {totalPages}
            </span>
            <button
              type="button"
              className="t-btn t-btn-sm"
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={page >= totalPages}
            >
              التالي
            </button>
          </div>
        )}

        {editAmount.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(editAmount.error)}
            </div>
          </div>
        )}
      </div>

      <p className="t-hint">
        المتبقي = المعتمد − المحصّل. الفلاتر محفوظة في عنوان الصفحة فتبقى عند التنقل بين الشاشات.
      </p>
    </div>
  );
}
