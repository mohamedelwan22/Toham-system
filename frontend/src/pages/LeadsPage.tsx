import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import '../styles/toham.css';

type LeadRow = {
  id: string;
  clientName: string;
  phone: string;
  districtId: string;
  districtName: string;
  opportunityId: string | null;
  opportunityName: string | null;
  visitDate: string | null;
  createdAt: string;
  offersCount: number;
  latestOffer: { id: string; offerNo: string; status: string; amount: number } | null;
  rejectedBefore: boolean;
};

type LeadsPayload = {
  rows: LeadRow[];
  total: number;
  page: number;
  pages: number;
};

const OFFER_STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  sent: 'تم الإرسال',
  followup_1: 'متابعة أولى',
  followup_2: 'متابعة ثانية',
  followup_3: 'متابعة ثالثة',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

const leadCount = (n: number): string =>
  n === 0 ? 'لا عملاء' : n === 1 ? 'عميل واحد' : n === 2 ? 'عميلان' : `${n} عملاء`;

/**
 * العملاء المحتملون: الفرص التي سُجّل لها اسم العميل وجواله ولم يُرسل لها عرض بعد.
 * يخرج العميل من هذه الشاشة بمجرد تعليم عرضه «تم الإرسال» فيظهر في «عروض السعر».
 */
export default function LeadsPage(): JSX.Element {
  // نتايج البحث العام في الهيدر بتفتح الشاشة دي بنفس الاسم في ?q، فالخانة
  // بتبدأ بيه والقائمة بتبقى مفلترة على العميل اللي المستخدم دوس عليه.
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [needle, setNeedle] = useState(() => (searchParams.get('q') ?? '').trim());
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setNeedle(search.trim());
      setPage(1);
    }, 300);
    return (): void => clearTimeout(timer);
  }, [search]);

  const leads = useQuery({
    queryKey: ['leads', needle, page],
    queryFn: async () =>
      (await api.get('/leads', { params: { q: needle, page } })).data.data as LeadsPayload,
  });

  const rows = leads.data?.rows ?? [];
  const total = leads.data?.total ?? 0;
  const pages = leads.data?.pages ?? 1;

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">العملاء المحتملون</h1>
          <p className="t-sub">
            كل فرصة سُجّل لها اسم العميل وجواله ولم يُرسل لها عرض بعد. بمجرد إرسال العرض ينتقل
            العميل إلى شاشة «عروض السعر».
          </p>
        </div>
        <div className="t-actions">
          <Link className="t-btn" to="/opportunities">
            الانتقال إلى الفرص
          </Link>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة العملاء المحتملين</h2>
          <span className="t-card-meta">{leadCount(total)}</span>
        </div>

        <div className="t-card-body">
          <div className="t-field" style={{ maxWidth: '360px' }}>
            <label className="t-label" htmlFor="leads-search">
              البحث
            </label>
            <input
              id="leads-search"
              className="t-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="اسم العميل أو الجوال أو اسم الفرصة"
            />
          </div>
        </div>

        {leads.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              تعذر تحميل العملاء المحتملين.
            </div>
          </div>
        )}

        {leads.isLoading ? (
          <div className="t-card-body">
            <div className="t-hint">جارٍ التحميل…</div>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا يوجد عملاء محتملون الآن</div>
            <div>حوّل فرصة إلى عميل محتمل من شاشة «الفرص»، وسيظهر هنا فورًا.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">الجوال</th>
                  <th scope="col">الحي</th>
                  <th scope="col">الفرصة</th>
                  <th scope="col">تاريخ الزيارة</th>
                  <th scope="col">العروض</th>
                  <th scope="col" className="t-col-actions">
                    الإجراء
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-name" data-label="العميل">
                      <div className="t-cell-strong">{row.clientName}</div>
                      {row.rejectedBefore && (
                        <span className="t-badge t-badge-late">رفض عرضًا سابقًا</span>
                      )}
                    </td>
                    <td className="t-cell-meta" data-label="الجوال">
                      <span dir="ltr">{row.phone}</span>
                    </td>
                    <td className="t-cell-meta" data-label="الحي">
                      {row.districtName || '—'}
                    </td>
                    <td className="t-cell-meta" data-label="الفرصة">
                      {row.opportunityName ?? '—'}
                    </td>
                    <td className="t-cell-date" data-label="تاريخ الزيارة">
                      {formatDate(row.visitDate)}
                    </td>
                    <td className="t-cell-meta" data-label="العروض">
                      {row.latestOffer ? (
                        <div className="t-cell-stack">
                          <span>{row.latestOffer.offerNo}</span>
                          <span className="t-hint">
                            {OFFER_STATUS_LABELS[row.latestOffer.status] ?? row.latestOffer.status}
                          </span>
                        </div>
                      ) : (
                        <span className="t-hint">لا عرض بعد</span>
                      )}
                    </td>
                    <td className="t-cell-actions">
                      <div className="t-row-actions">
                        {row.latestOffer ? (
                          <Link className="t-btn t-btn-sm" to={`/offers/${row.latestOffer.id}`}>
                            فتح العرض
                          </Link>
                        ) : (
                          <Link
                            className="t-btn t-btn-accent t-btn-sm"
                            to={`/offers?opportunityId=${row.opportunityId ?? ''}`}
                          >
                            إنشاء عرض
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="t-card-foot">
            <button
              type="button"
              className="t-btn t-btn-ghost"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1}
            >
              السابق
            </button>
            <span className="t-card-meta">
              صفحة {page} من {pages}
            </span>
            <button
              type="button"
              className="t-btn t-btn-ghost"
              onClick={() => setPage((current) => Math.min(pages, current + 1))}
              disabled={page >= pages}
            >
              التالي
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
