import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import '../styles/toham.css';

type PaymentLine = {
  id: string;
  seq: number;
  date: string;
  amount: number;
  method: string;
  note: string | null;
};

type PaymentRow = {
  offerId: string;
  offerNo: string;
  clientName: string;
  phone: string;
  districtName: string;
  opportunityName: string | null;
  approvedAmount: number;
  approvedAt: string;
  installmentsCount: number;
  collected: number;
  remaining: number;
  paymentsCount: number;
  lastPaymentDate: string | null;
  payments: PaymentLine[];
};

type PaymentsPayload = {
  rows: PaymentRow[];
  summary: {
    count: number;
    approvedTotal: number;
    collectedTotal: number;
    remainingTotal: number;
    settledCount: number;
  };
};

const money = formatMoney;

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub: ReactNode }): JSX.Element {
  return (
    <div className="t-card t-kpi">
      <div className="t-label">{label}</div>
      <div
        style={{
          fontSize: 'var(--text-24)',
          fontWeight: 'var(--weight-heavy)',
          lineHeight: 1.3,
          fontVariantNumeric: 'tabular-nums',
          color: 'var(--text)',
        }}
      >
        {value}
      </div>
      <div className="t-hint">{sub}</div>
    </div>
  );
}

const projectCount = (n: number): string =>
  n === 0 ? 'لا مشاريع' : n === 1 ? 'مشروع واحد' : n === 2 ? 'مشروعان' : `${n} مشاريع`;

/**
 * الدفعات: كل مشروع معتمد ودفعاته والمتبقي على العميل.
 * الأرقام تُقرأ من جدول الدفعات في كل مرة تُفتح فيها الشاشة، فأي دفعة تُسجَّل
 * أو تُعدَّل في شاشة العرض تظهر هنا محدَّثة دون خطوة إضافية.
 */
export default function PaymentsPage(): JSX.Element {
  const [search, setSearch] = useState('');
  const [needle, setNeedle] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setNeedle(search.trim()), 300);
    return (): void => clearTimeout(timer);
  }, [search]);

  const payments = useQuery({
    queryKey: ['payments-overview', needle],
    queryFn: async () =>
      (await api.get('/payments/overview', { params: { q: needle } })).data.data as PaymentsPayload,
    // كل ما تُفتح الشاشة يُعاد الجلب، فأي دفعة جديدة تظهر فورًا.
    refetchOnMount: 'always',
  });

  const rows = payments.data?.rows ?? [];
  const summary = payments.data?.summary;

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">الدفعات</h1>
          <p className="t-sub">
            دفعات كل عميل والمتبقي عليه. تسجيل الدفعة نفسها يتم من صفحة العرض.
          </p>
        </div>
        <div className="t-actions">
          <Link className="t-btn" to="/approvals">
            المشاريع المعتمدة
          </Link>
        </div>
      </div>

      <div
        className="t-kpi-grid"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}
      >
        <Kpi
          label="المبلغ المعتمد"
          value={
            <>
              <span className="t-cell-num">{money(summary?.approvedTotal ?? 0)}</span> ر.س
            </>
          }
          sub={projectCount(summary?.count ?? 0)}
        />
        <Kpi
          label="المحصّل"
          value={
            <>
              <span className="t-cell-num">{money(summary?.collectedTotal ?? 0)}</span> ر.س
            </>
          }
          sub="مجموع الدفعات المسجلة"
        />
        <Kpi
          label="المتبقي"
          value={
            <>
              <span className="t-cell-num">{money(summary?.remainingTotal ?? 0)}</span> ر.س
            </>
          }
          sub="المعتمد مطروحًا منه المحصّل"
        />
        <Kpi
          label="مشاريع مسددة"
          value={<span className="t-cell-num">{summary?.settledCount ?? 0}</span>}
          sub={`من ${projectCount(summary?.count ?? 0)}`}
        />
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">دفعات المشاريع</h2>
          <span className="t-card-meta">{projectCount(rows.length)}</span>
        </div>

        <div className="t-card-body">
          <div className="t-field" style={{ maxWidth: '360px' }}>
            <label className="t-label" htmlFor="payments-search">
              البحث
            </label>
            <input
              id="payments-search"
              className="t-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="اسم العميل أو الجوال"
            />
          </div>
        </div>

        {payments.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذر تحميل الدفعات.
            </div>
          </div>
        )}

        {payments.isLoading ? (
          <div className="t-card-body">
            <div className="t-hint">جارٍ التحميل…</div>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا توجد دفعات بعد</div>
            <div>تُسجَّل الدفعة من صفحة العرض بعد اعتماده، وتظهر هنا فور تسجيلها.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">العرض</th>
                  <th scope="col">المعتمد</th>
                  <th scope="col">المحصّل</th>
                  <th scope="col">المتبقي</th>
                  <th scope="col">الدفعات</th>
                  <th scope="col">آخر دفعة</th>
                  <th scope="col" className="t-col-actions">
                    الإجراء
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <Fragment key={row.offerId}>
                    <tr>
                      <td className="t-cell-name" data-label="العميل">
                        <div className="t-cell-strong">{row.clientName}</div>
                        <div className="t-cell-muted">{row.districtName}</div>
                      </td>
                      <td className="t-cell-meta" data-label="العرض">
                        {row.offerNo}
                      </td>
                      <td className="t-cell-amount" data-label="المعتمد">
                        {money(row.approvedAmount)}
                      </td>
                      <td className="t-cell-amount" data-label="المحصّل">
                        {money(row.collected)}
                      </td>
                      <td className="t-cell-amount" data-label="المتبقي">
                        <strong>{money(row.remaining)}</strong>
                      </td>
                      <td className="t-cell-meta" data-label="الدفعات">
                        {row.paymentsCount} من {row.installmentsCount}
                      </td>
                      <td className="t-cell-date" data-label="آخر دفعة">
                        {row.lastPaymentDate ? formatDate(row.lastPaymentDate) : '—'}
                      </td>
                      <td className="t-cell-actions">
                        <div className="t-row-actions">
                          <button
                            type="button"
                            className="t-btn t-btn-sm"
                            onClick={() => setOpenId(openId === row.offerId ? null : row.offerId)}
                            aria-expanded={openId === row.offerId}
                          >
                            {openId === row.offerId ? 'إخفاء الدفعات' : 'تفاصيل الدفعات'}
                          </button>
                          <Link className="t-btn t-btn-accent t-btn-sm" to={`/offers/${row.offerId}`}>
                            تسجيل دفعة
                          </Link>
                        </div>
                      </td>
                    </tr>
                    {openId === row.offerId && (
                      <tr>
                        <td colSpan={8}>
                          {row.payments.length === 0 ? (
                            <div className="t-hint">لا توجد دفعات مسجلة لهذا العرض بعد.</div>
                          ) : (
                            <table className="t-table">
                              <thead>
                                <tr>
                                  <th scope="col">#</th>
                                  <th scope="col">التاريخ</th>
                                  <th scope="col">المبلغ</th>
                                  <th scope="col">الطريقة</th>
                                  <th scope="col">ملاحظة</th>
                                </tr>
                              </thead>
                              <tbody>
                                {row.payments.map((payment) => (
                                  <tr key={payment.id}>
                                    <td className="t-cell-num" data-label="#">
                                      {payment.seq}
                                    </td>
                                    <td className="t-cell-date" data-label="التاريخ">
                                      {formatDate(payment.date)}
                                    </td>
                                    <td className="t-cell-amount" data-label="المبلغ">
                                      {money(payment.amount)}
                                    </td>
                                    <td className="t-cell-meta" data-label="الطريقة">
                                      {payment.method || '—'}
                                    </td>
                                    <td className="t-cell-meta" data-label="ملاحظة">
                                      {payment.note || '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
