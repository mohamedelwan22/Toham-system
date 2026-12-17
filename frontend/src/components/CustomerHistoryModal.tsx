import { useQuery } from '@tanstack/react-query';
import { api, errorMessage, type OfferStatus, type OpportunityStatus } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import '../styles/toham.css';
import { REJECTION_CATEGORY_LABELS, rejectionLabel } from '../lib/rejectionLabels';

type HistoryOpportunity = {
  id: string;
  name: string;
  status: OpportunityStatus;
  visitDate: string;
  result: string;
  createdAt: string;
  district: string | null;
};

type HistoryOffer = {
  id: string;
  offerNo: string;
  amount: string;
  status: OfferStatus;
  offerDate: string;
  sentAt: string | null;
  closedAt: string | null;
  rejectionCategory: string | null;
  rejectionReason: string | null;
  repName: string | null;
  approved: boolean;
};

type HistoryProject = {
  offerId: string;
  offerNo: string;
  approvedAmount: string;
  approvedAt: string;
  installmentsCount: number;
  collected: number;
  remaining: number;
};

type History = {
  found: boolean;
  matchedBy: 'phone' | 'name';
  customer: { name: string | null; phone: string | null; district: string | null };
  rejectedBefore: boolean;
  opportunities: HistoryOpportunity[];
  offers: HistoryOffer[];
  projects: HistoryProject[];
};

const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

const OPPORTUNITY_STATUS_LABELS: Record<OpportunityStatus, string> = {
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

const offerTone = (status: OfferStatus): string => {
  if (status === 'approved') return 't-badge t-badge-done';
  if (status === 'rejected') return 't-badge t-badge-late';
  if (status === 'draft') return 't-badge';
  return 't-badge t-badge-upcoming';
};

/**
 * تاريخ العميل الكامل: الفرص، عروض السعر، والمشاريع المعتمدة.
 *
 * للقراءة فقط — مفيش أي إجراء من جواه، عشان الشاشة تفضل مرجعًا لا يغيّر شيئًا.
 * الربط برقم الجوال أساسًا، والاسم تلميح لما الجوال مش متسجل.
 */
export default function CustomerHistoryModal({
  phone,
  name,
  onClose,
}: {
  phone: string;
  name: string;
  onClose: () => void;
}) {
  const history = useQuery({
    queryKey: ['customer-history', phone, name],
    queryFn: async () => {
      const res = await api.get('/customers/history', { params: { phone, name } });
      return res.data.data as History;
    },
  });

  const data = history.data;
  // أي قايمة جاية من الخادم بتتقرأ كمصفوفة دايمًا: رد قصير (نسخة قديمة من
  // الـAPI مثلًا) ما يوقّعش الشاشة كلها ويخليها بيضاء من غير رسالة.
  const opportunities = data?.opportunities ?? [];
  const offers = data?.offers ?? [];
  const projects = data?.projects ?? [];
  const empty =
    !data || (opportunities.length === 0 && offers.length === 0 && projects.length === 0);

  return (
    <div
      className="t-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="t-modal"
        style={{ maxWidth: 780 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-history-title"
      >
        <div className="t-modal-head">
          <div>
            <h2 className="t-modal-title" id="customer-history-title">
              تاريخ العميل — {name || phone}
            </h2>
            <span className="t-card-meta">
              <span dir="ltr">{phone}</span>
              <span>
                {data?.matchedBy === 'name'
                  ? ' — طابق بالاسم، ولا يوجد جوال مسجل'
                  : ' — مربوط برقم الجوال'}
              </span>
            </span>
          </div>
          <button
            type="button"
            className="t-btn t-btn-ghost t-btn-sm"
            onClick={onClose}
            aria-label="إغلاق تاريخ العميل"
          >
            إغلاق
          </button>
        </div>

        <div className="t-modal-body">
          {history.isLoading && <p className="t-hint">جارٍ تحميل تاريخ العميل…</p>}
          {history.isError && (
            <div className="t-alert" role="alert">
              {errorMessage(history.error)}
            </div>
          )}

          {data && empty && (
            <div className="t-empty">
              <div className="t-empty-title">لا يوجد تاريخ سابق</div>
              <div>لا توجد على هذا العميل فرصة ولا عرض سعر ولا مشروع على المنصة حتى الآن.</div>
            </div>
          )}

          {data && !empty && (
            <>
              <div className="t-row-actions t-row-actions-wrap">
                <span className="t-badge">{`${offers.length} عرض`}</span>
                <span className="t-badge">{`${opportunities.length} فرصة`}</span>
                <span className={projects.length > 0 ? 't-badge t-badge-done' : 't-badge'}>
                  {`${projects.length} مشروع معتمد`}
                </span>
                {data.rejectedBefore && <span className="t-badge t-badge-late">رفض سابق</span>}
              </div>

              <div>
                <div className="t-card-section-head">
                  <h3 className="t-card-section-title">عروض السعر</h3>
                </div>
                {offers.length === 0 ? (
                  <p className="t-hint">لا توجد عروض سعر.</p>
                ) : (
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th scope="col">العرض</th>
                        <th scope="col">القيمة</th>
                        <th scope="col">الحالة</th>
                        <th scope="col">المندوب</th>
                      </tr>
                    </thead>
                    <tbody>
                      {offers.map((offer) => (
                        <tr key={offer.id}>
                          <td className="t-cell-name" data-label="العرض">
                            <div>{offer.offerNo}</div>
                            {offer.status === 'rejected' && (
                              <div className="t-hint">
                                {offer.rejectionReason ?? 'سبب الرفض غير مسجّل'}
                              </div>
                            )}
                          </td>
                          <td className="t-cell-amount t-cell-nowrap" data-label="القيمة">
                            {formatMoney(offer.amount)} ر.س
                          </td>
                          <td className="t-cell-status" data-label="الحالة">
                            <div>
                              <span className={offerTone(offer.status)}>
                                {OFFER_STATUS_LABELS[offer.status]}
                              </span>
                            </div>
                            {offer.status === 'rejected' && offer.rejectionCategory && (
                              <div className="t-hint">
                                {rejectionLabel(offer.rejectionCategory)}
                              </div>
                            )}
                          </td>
                          <td className="t-cell-meta" data-label="المندوب">
                            <div>{offer.repName ?? '—'}</div>
                            <div className="t-hint t-cell-nowrap">
                              {formatDate(offer.offerDate)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div>
                <div className="t-card-section-head">
                  <h3 className="t-card-section-title">الفرص</h3>
                </div>
                {opportunities.length === 0 ? (
                  <p className="t-hint">لا توجد فرص.</p>
                ) : (
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th scope="col">الفرصة</th>
                        <th scope="col">الحالة</th>
                        <th scope="col">الحي</th>
                        <th scope="col">تاريخ الزيارة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {opportunities.map((opportunity) => (
                        <tr key={opportunity.id}>
                          <td className="t-cell-name" data-label="الفرصة">
                            {opportunity.name}
                          </td>
                          <td className="t-cell-status" data-label="الحالة">
                            <span className="t-badge">
                              {OPPORTUNITY_STATUS_LABELS[opportunity.status] ?? opportunity.status}
                            </span>
                          </td>
                          <td className="t-cell-meta" data-label="الحي">
                            {opportunity.district ?? '—'}
                          </td>
                          <td className="t-cell-date" data-label="تاريخ الزيارة">
                            {formatDate(opportunity.visitDate)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div>
                <div className="t-card-section-head">
                  <h3 className="t-card-section-title">المشاريع المعتمدة</h3>
                </div>
                {projects.length === 0 ? (
                  <p className="t-hint">لا توجد مشاريع معتمدة.</p>
                ) : (
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th scope="col">العرض</th>
                        <th scope="col">المبلغ المعتمد</th>
                        <th scope="col">تاريخ التعميد</th>
                        <th scope="col">المحصّل</th>
                        <th scope="col">المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((project) => (
                        <tr key={project.offerId}>
                          <td className="t-cell-name" data-label="العرض">
                            <div>{project.offerNo}</div>
                            <div className="t-hint">{`${project.installmentsCount} أقساط`}</div>
                          </td>
                          <td className="t-cell-amount t-cell-nowrap" data-label="المبلغ المعتمد">
                            {formatMoney(project.approvedAmount)} ر.س
                          </td>
                          <td className="t-cell-date" data-label="تاريخ التعميد">
                            {formatDate(project.approvedAt)}
                          </td>
                          <td className="t-cell-amount t-cell-nowrap" data-label="المحصّل">
                            {formatMoney(project.collected)} ر.س
                          </td>
                          <td className="t-cell-amount t-cell-nowrap" data-label="المتبقي">
                            {formatMoney(project.remaining)} ر.س
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>

        <div className="t-modal-foot">
          <button type="button" className="t-btn" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
