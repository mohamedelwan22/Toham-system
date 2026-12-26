import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isOfferDecided } from '../lib/offerStatus';
import { formatDate, formatMoney, formatShortDate } from '../lib/format';
import StatusBadge from '../components/StatusBadge';
import DateField from '../components/DateField';
import Rule72Chip from '../components/Rule72Chip';
import MandatoryChip from '../components/MandatoryChip';
import '../styles/toham.css';
import { todayLocal } from '../lib/today';
import { REJECTION_CATEGORY_LABELS, rejectionLabel } from '../lib/rejectionLabels';

type Offer = {
  id: string;
  offerNo: string;
  amount: string;
  offerDate: string;
  sentAt: string | null;
  status: string;
  elapsedHours: number | null;
  reminderDue: boolean;
  mandatoryRemaining: number;
  mandatoryDone: boolean;
  decided: boolean;
  nextSeq: number | null;
  closedAt: string | null;
  lead: {
    id: string;
    clientName: string;
    phone: string;
    districtId: string;
    district: { name: string } | null;
    opportunity?: { id: string; name: string; status: string } | null;
  };
  serverNow?: string;
  // المبالغ محسوبة على الخادم (البند ١٢)، والفرونت بيعرض مش بيجمع.
  collected?: number;
  approvedTotal?: number;
  remaining?: number;
  deadlineAt?: string | null;
  remainingSeconds?: number | null;
  ruleHours?: number;
  followups: Array<{ id: string; seq: number; date: string; text: string }>;
  approval: { approvedAmount: string; installmentsCount: number; approvedAt: string } | null;
  rejectionCategory: string | null;
  rejectionReason: string | null;
  assignedRepName?: string | null;
  payments: Array<{ id: string; seq: number; amount: string; date: string; method: string }>;
};



const today = () => todayLocal();

export default function OfferDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { user } = useAuth();

  const [text, setText] = useState('');
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState('');
  const [approvedAmount, setApprovedAmount] = useState('');
  const [installments, setInstallments] = useState('3');
  const [payment, setPayment] = useState({
    amount: '',
    method: 'تحويل بنكي',
    date: today(),
  });
  // متابعة إضافية: تُفتح بزر صريح، ومتاحة في أي وقت حتى بعد القرار.
  const [extraOpen, setExtraOpen] = useState(false);
  const [extraText, setExtraText] = useState('');
  const [extraDate, setExtraDate] = useState(today());

  const offer = useQuery({
    queryKey: ['offer', id],
    queryFn: async () => (await api.get(`/offers/${id}`)).data.data as Offer,
  });


  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['offer', id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['offers'] });
    qc.invalidateQueries({ queryKey: ['opportunities'] });
    qc.invalidateQueries({ queryKey: ['admin-offers'] });
    qc.invalidateQueries({ queryKey: ['admin-dashboard'] });
  };

  const send = useMutation({
    mutationFn: async () => api.post(`/offers/${id}/send`),
    onSuccess: refresh,
  });
  const followup = useMutation({
    mutationFn: async () => api.post(`/offers/${id}/followups`, { text, date }),
    onSuccess: () => {
      setText('');
      refresh();
    },
  });
  const extraFollowup = useMutation({
    mutationFn: async () =>
      api.post(`/offers/${id}/followups/extra`, { text: extraText, date: extraDate }),
    onSuccess: () => {
      setExtraText('');
      refresh();
    },
  });
  const approve = useMutation({
    mutationFn: async () =>
      api.post(`/offers/${id}/approve`, {
        approvedAmount,
        installmentsCount: Number(installments),
      }),
    onSuccess: refresh,
  });
  const reject = useMutation({
    mutationFn: async () =>
      api.post(`/offers/${id}/reject`, { reason, rejectionCategory: category }),
    onSuccess: () => {
      setReason('');
      setCategory('');
      refresh();
    },
  });
  const addPayment = useMutation({
    mutationFn: async () => api.post(`/offers/${id}/payments`, payment),
    onSuccess: () => {
      setPayment({ ...payment, amount: '' });
      refresh();
    },
  });

  // إلغاء الاعتماد للمندوب وحده: بيرجّع العرض مرحلة لورا ويشيل التعميد.
  // خطوتين: زرار بيفتح تأكيد، والتأكيد هو اللي بينفّذ.
  const [confirmUnapprove, setConfirmUnapprove] = useState(false);
  const unapprove = useMutation({
    mutationFn: async () => api.post(`/offers/${id}/unapprove`, {}),
    onSuccess: () => {
      setConfirmUnapprove(false);
      refresh();
    },
  });

  // حذف الدفعة: بسبب مكتوب إلزامي، والسجل بيحفظ الدفعة كاملة.
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const deletePayment = useMutation({
    mutationFn: async () =>
      api.delete(`/offers/${id}/payments/${deletePaymentId}`, { data: { reason: deleteReason.trim() } }),
    onSuccess: () => {
      setDeletePaymentId(null);
      setDeleteReason('');
      refresh();
    },
  });

  if (offer.isLoading) return <p className="t-hint">جارٍ التحميل…</p>;
  if (offer.error) return <p className="t-error">{errorMessage(offer.error)}</p>;
  if (!offer.data) return null;

  const o = offer.data;
  // العرض يتعرف باسم الفرصة، لا باسم العميل.
  // اسم الفرصة بييجي مع العرض نفسه من الخادم، مش من لوب على صفحات الفرص.
  const opportunityName = o.lead.opportunity?.name ?? o.lead.clientName;
  const opportunityStatus = o.lead.opportunity?.status ?? null;
  const opportunityOpen =
    opportunityStatus === 'opportunity' || opportunityStatus === 'lead';
  // العرض المعتمد أو المرفوض مقفول: مفيش متابعة مستحقة ولا فورم متابعة إلزامية.
  const decided = o.decided ?? isOfferDecided(o.status);
  // الأرقام محسوبة على الخادم (collected/approvedTotal/remaining)، والفرونت
  // بيعرض بس؛ الحساب المحلي بقى احتياطيًا لو الرد قديم.
  const collected =
    o.collected ?? o.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const approvedTotal = o.approvedTotal ?? (o.approval ? Number(o.approval.approvedAmount) : 0);
  const remaining = o.remaining ?? approvedTotal - collected;

  // T012: every follow-up that exists is drawn. The first three are the
  // mandatory sequence; anything past them is an additional follow-up and is
  // labelled as such, in the stepper and in the log underneath it.
  const followupLabel = (seq: number) => (seq <= 3 ? `متابعة ${seq}` : `متابعة إضافية ${seq}`);
  const extraSeqs = o.followups
    .filter((f) => f.seq > 3)
    .map((f) => f.seq)
    .sort((a, b) => a - b);
  const steps = [1, 2, 3, ...extraSeqs];
  if (!decided && o.nextSeq !== null && o.nextSeq > 3 && !steps.includes(o.nextSeq)) {
    steps.push(o.nextSeq);
  }
  const decisionStep = steps.length + 1;

  return (
    <div className="t-page">
      <nav aria-label="مسار الصفحة" className="t-hint">
        <Link to={user?.role === 'admin' ? '/admin/offers' : '/offers'} style={{ color: 'var(--brand)', fontWeight: 700 }}>
          عروض السعر
        </Link>
        <span> / </span>
        <span>{o.offerNo}</span>
      </nav>

      <div className="t-header">
        <div className="t-header-text">
          <div className="t-title-row">
            <h1 className="t-title">{opportunityName}</h1>
            <StatusBadge status={o.status} />
            <Rule72Chip
              status={o.status}
              sentAt={o.sentAt}
              remainingSeconds={o.remainingSeconds}
              ruleHours={o.ruleHours}
            />
            <MandatoryChip status={o.status} mandatoryRemaining={o.mandatoryRemaining} />
          </div>
          <p className="t-sub">
            {o.offerNo} · قيمة العرض <span className="t-num">{formatMoney(o.amount)}</span> ر.س
          </p>
          <div className="t-def">
            <div className="t-def-item">
              <span className="t-def-label">تاريخ الإرسال</span>
              <span className="t-def-value t-num">
                {o.sentAt ? formatDate(o.sentAt) : 'لم يُرسل بعد'}
              </span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">العميل</span>
              <span className="t-def-value">{o.lead.clientName}</span>
              {o.lead.phone && (
                <span className="t-hint" dir="ltr">
                  {o.lead.phone}
                </span>
              )}
            </div>
            <div className="t-def-item">
              <span className="t-def-label">الحي</span>
              <span className="t-def-value">{o.lead.district?.name ?? '—'}</span>
            </div>
            {user?.role === 'admin' && (
              <div className="t-def-item">
                <span className="t-def-label">المندوب المسند له الحي</span>
                <span className="t-def-value">{o.assignedRepName ?? 'غير محدد'}</span>
              </div>
            )}
          </div>
          <p className="t-hint">
            {o.lead.opportunity ? (
              opportunityOpen ? (
                <Link
                  to={`/opportunities?leadId=${o.lead.id}`}
                  style={{ color: 'var(--brand)', fontWeight: 700 }}
                >
                  الفرصة ما زالت في قائمة الفرص — افتحها
                </Link>
              ) : (
                'الفرصة انتقلت إلى العروض، ولم تعد تظهر في قائمة الفرص.'
              )
            ) : (
              'عرض مباشر: مسجّل من غير فرصة ولا حي، والعميل مربوط بالمندوب.'
            )}
          </p>
        </div>
      </div>

      {o.status === 'rejected' && (
        <section className="t-card" aria-labelledby="offer-rejection-title">
          <div className="t-card-head">
            <h2 className="t-card-title" id="offer-rejection-title">سبب الرفض</h2>
            {o.rejectionCategory && (
              <span className="t-badge t-badge-late">
                {rejectionLabel(o.rejectionCategory) || 'غير محدد'}
              </span>
            )}
          </div>
          <div className="t-card-body">
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0 }}>
              {o.rejectionReason ?? 'لا يوجد سبب مكتوب لهذا العرض.'}
            </p>
          </div>
        </section>
      )}

      {!decided && o.reminderDue && (
        <div className="t-alert" role="alert">
          <div>
            <b>مرت {o.elapsedHours} ساعة دون تسجيل متابعة</b>
            <div>سجل نتيجة المتابعة الآن أو حوّل العرض إلى رفض بسبب مكتوب.</div>
          </div>
        </div>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">المتابعات</h2>
          <span className="t-card-meta">
            المتبقي الإلزامي: {o.mandatoryRemaining} · المنقضي:{' '}
            <span className="t-num">{o.elapsedHours ?? '—'}</span> ساعة
          </span>
        </div>

        <div className="t-stepper">
          {[1, 2, 3].map((seq) => {
            const done = o.followups.find((f) => f.seq === seq);
            const isNext = !decided && !done && seq === o.nextSeq;
            const cls = done ? 't-step t-step--done' : isNext ? 't-step t-step--now' : 't-step';
            return (
              <div key={seq} className={cls}>
                <span className="t-step-dot">{done ? '✓' : <span className="t-num">{seq}</span>}</span>
                <span className="t-step-title">{`متابعة ${seq}`}</span>
                <span className="t-step-meta">
                  {done ? (
                    <span className="t-num">{formatDate(done.date)}</span>
                  ) : isNext ? (
                    'مستحقة الآن'
                  ) : (
                    `تُفتح بعد ${seq - 1}`
                  )}
                </span>
              </div>
            );
          })}
          <div className={decided ? 't-step t-step--done' : 't-step'}>
            <span className="t-step-dot">{decided ? '✓' : <span className="t-num">4</span>}</span>
            <span className="t-step-title">القرار</span>
            <span className="t-step-meta">{decided ? 'تم' : 'بانتظار القرار'}</span>
          </div>
        </div>

        <div className="t-extra-row">
          {extraSeqs.map((seq) => {
            const f = o.followups.find((item) => item.seq === seq);
            return (
              <span key={seq} className="t-chip">
                إضافية <span className="t-num">{seq}</span> ·{' '}
                <span className="t-num">{formatShortDate(f?.date)}</span>
              </span>
            );
          })}
          {!decided && o.nextSeq !== null && o.nextSeq > 3 && !extraSeqs.includes(o.nextSeq) && (
            <span className="t-chip t-chip--now">
              إضافية <span className="t-num">{o.nextSeq}</span> · مستحقة الآن
            </span>
          )}
          {(decided || o.mandatoryDone) && (
            <button
              type="button"
              className="t-btn t-btn-sm t-btn-accent"
              onClick={() => {
                if (decided) setExtraOpen(true);
                window.setTimeout(() => {
                  document
                    .getElementById(decided ? 'extra-followup-text' : 'followup-text')
                    ?.focus();
                }, 0);
              }}
            >
              + إضافة متابعة
            </button>
          )}
        </div>

        {o.followups.length > 0 && (
          <div className="t-table-wrap" style={{ maxHeight: 'none' }}>
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">المتابعة</th>
                  <th scope="col">التاريخ</th>
                  <th scope="col">النتيجة</th>
                </tr>
              </thead>
              <tbody>
                {o.followups.map((f) => (
                  <tr key={f.id}>
                    <td className="t-cell-name" data-label="المتابعة">
                      <span className={f.seq <= 3 ? 't-badge t-badge-done' : 't-badge t-badge-brand'}>
                        {followupLabel(f.seq)}
                      </span>
                    </td>
                    <td className="t-cell-date" data-label="التاريخ">
                      <span className="t-num">{formatDate(f.date)}</span>
                    </td>
                    <td className="t-cell-meta" data-label="النتيجة">
                      {f.text}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!decided && !o.sentAt && (
          <div className="t-card-section">
            <div>
              <button
                type="button"
                className="t-btn t-btn-primary"
                disabled={send.isPending}
                onClick={() => send.mutate()}
              >
                {send.isPending ? 'جارٍ التسجيل…' : 'تم إرسال العرض'}
              </button>
            </div>
            {send.isError && <p className="t-error">{errorMessage(send.error)}</p>}
          </div>
        )}

        {!decided && o.sentAt && (
          <div className="t-card-section">
            <div className="t-card-section-head">
              <h3 className="t-card-section-title">
                {o.mandatoryDone ? 'متابعة إضافية' : 'تسجيل المتابعة'}
              </h3>
              <span className="t-card-meta">
                {o.mandatoryDone
                  ? 'المتابعات الإلزامية الثلاثة مكتملة — يمكنك تسجيل أي عدد إضافي'
                  : `المتبقي الإلزامي: ${o.mandatoryRemaining}`}
              </span>
            </div>
            <div className="t-field">
              <label className="t-label" htmlFor="followup-text">
                نتيجة المتابعة
              </label>
              <textarea
                id="followup-text"
                className="t-input t-textarea"
                placeholder="اكتب ما قاله العميل بالضبط…"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <div className="t-field" style={{ maxWidth: 200 }}>
              <label className="t-label" htmlFor="followup-date">
                تاريخ المتابعة
              </label>
              <DateField
                id="followup-date"
                className="t-input"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div>
              <button
                type="button"
                className="t-btn t-btn-primary"
                disabled={followup.isPending || text.trim().length === 0}
                onClick={() => followup.mutate()}
              >
                {o.nextSeq !== null && o.nextSeq > 3 ? 'إضافة متابعة إضافية' : 'تسجيل المتابعة'}
              </button>
            </div>
            {followup.isError && <p className="t-error">{errorMessage(followup.error)}</p>}
          </div>
        )}

        {decided && (
          <div className="t-card-section">
            <div className="t-card-section-head">
              <div>
                <h3 className="t-card-section-title">متابعة إضافية</h3>
                <p className="t-hint">
                  سجّل أي عدد من المتابعات الإضافية في أي وقت، حتى بعد اعتماد العرض أو رفضه.
                </p>
              </div>
              {!extraOpen && (
                <button
                  type="button"
                  className="t-btn t-btn-accent"
                  onClick={() => setExtraOpen(true)}
                >
                  + إضافة متابعة إضافية
                </button>
              )}
            </div>

            {extraOpen && (
              <>
                <div className="t-field">
                  <label className="t-label" htmlFor="extra-followup-text">
                    نتيجة المتابعة الإضافية
                  </label>
                  <textarea
                    id="extra-followup-text"
                    className="t-input t-textarea"
                    placeholder="اكتب ما قاله العميل بالضبط…"
                    value={extraText}
                    onChange={(e) => setExtraText(e.target.value)}
                  />
                </div>
                <div className="t-field" style={{ maxWidth: 200 }}>
                  <label className="t-label" htmlFor="extra-followup-date">
                    تاريخ المتابعة
                  </label>
                  <DateField
                    id="extra-followup-date"
                    className="t-input"
                    dir="ltr"
                    value={extraDate}
                    onChange={(e) => setExtraDate(e.target.value)}
                  />
                </div>
                <div className="t-actions">
                  <button
                    type="button"
                    className="t-btn t-btn-primary"
                    disabled={extraFollowup.isPending || extraText.trim().length === 0}
                    onClick={() => extraFollowup.mutate()}
                  >
                    {extraFollowup.isPending ? 'جارٍ الحفظ…' : 'حفظ المتابعة الإضافية'}
                  </button>
                  <button
                    type="button"
                    className="t-btn t-btn-ghost"
                    disabled={extraFollowup.isPending}
                    onClick={() => {
                      setExtraOpen(false);
                      setExtraText('');
                    }}
                  >
                    إلغاء
                  </button>
                </div>
                {extraFollowup.isError && (
                  <p className="t-error">{errorMessage(extraFollowup.error)}</p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">القرار</h2>
        </div>

        <div className="t-card-body t-stack">
          {decided ? (
            <div className="t-stack">
              <div className="t-def">
                {o.approval ? (
                  <>
                    <div className="t-def-item">
                      <span className="t-def-label">المبلغ المعتمد</span>
                      <span className="t-def-value">
                        <span className="t-num">{formatMoney(o.approval.approvedAmount)}</span> ر.س
                      </span>
                    </div>
                    <div className="t-def-item">
                      <span className="t-def-label">عدد الدفعات</span>
                      <span className="t-def-value">
                        <span className="t-num">{o.approval.installmentsCount}</span>
                      </span>
                    </div>
                    <div className="t-def-item">
                      <span className="t-def-label">تاريخ القرار</span>
                      <span className="t-def-value t-num">{formatDate(o.approval.approvedAt)}</span>
                    </div>
                    {user?.role === 'rep' && (
                      <div className="t-def-item">
                        <span className="t-def-label">إلغاء الاعتماد</span>
                        <span className="t-def-value">
                          {confirmUnapprove ? (
                            <span className="t-stack" style={{ gap: 'var(--space-2)' }}>
                              <span className="t-hint">
                                إلغاء الاعتماد يعيد العرض إلى حالة «مُرسل» ويحذف التعميد من التقارير. هل أنت متأكد؟
                              </span>
                              <span style={{ display: 'flex', gap: 'var(--space-2)' }}>
                                <button
                                  type="button"
                                  className="t-btn t-btn-danger t-btn-sm"
                                  disabled={unapprove.isPending}
                                  onClick={() => unapprove.mutate()}
                                >
                                  {unapprove.isPending ? 'جارٍ الإلغاء…' : 'تأكيد إلغاء الاعتماد'}
                                </button>
                                <button
                                  type="button"
                                  className="t-btn t-btn-ghost t-btn-sm"
                                  disabled={unapprove.isPending}
                                  onClick={() => setConfirmUnapprove(false)}
                                >
                                  رجوع
                                </button>
                              </span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="t-btn t-btn-sm"
                              disabled={o.payments.length > 0 || unapprove.isPending}
                              onClick={() => setConfirmUnapprove(true)}
                            >
                              إلغاء الاعتماد
                            </button>
                          )}
                          {o.payments.length > 0 && (
                            <span className="t-hint">غير متاح: توجد دفعات مسجّلة على العرض. احذف الدفعات أولًا.</span>
                          )}
                          {unapprove.isError && (
                            <span className="t-error">{errorMessage(unapprove.error)}</span>
                          )}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="t-def-item">
                      <span className="t-def-label">القرار</span>
                      <span className="t-def-value">مرفوض</span>
                    </div>
                    <div className="t-def-item">
                      <span className="t-def-label">تصنيف السبب</span>
                      <span className="t-def-value">
                        {rejectionLabel(o.rejectionCategory) || 'غير محدد'}
                      </span>
                    </div>
                    <div className="t-def-item">
                      <span className="t-def-label">تاريخ القرار</span>
                      <span className="t-def-value t-num">{formatDate(o.closedAt)}</span>
                    </div>
                  </>
                )}
              </div>
              <p className="t-hint">القرار نهائي، ولا يمكن تغييره من الشاشة.</p>
            </div>
          ) : (
            <>
              <div className="t-card-section-head">
                <h3 className="t-card-section-title">تعميد العرض</h3>
              </div>
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="approve-amount">
                    المبلغ المعتمد
                  </label>
                  <input
                    id="approve-amount"
                    className="t-input t-num"
                    dir="ltr"
                    inputMode="decimal"
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    placeholder={o.amount}
                  />
                </div>
                <div className="t-field">
                  <label className="t-label" htmlFor="approve-installments">
                    عدد الدفعات
                  </label>
                  <input
                    id="approve-installments"
                    className="t-input t-num"
                    dir="ltr"
                    inputMode="numeric"
                    value={installments}
                    onChange={(e) => setInstallments(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <button
                  type="button"
                  className="t-btn t-btn-primary"
                  disabled={!approvedAmount || approve.isPending}
                  onClick={() => approve.mutate()}
                >
                  {approve.isPending ? 'جارٍ التعميد…' : 'تعميد'}
                </button>
              </div>

              <div className="t-card-section-head">
                <h3 className="t-card-section-title">رفض العرض</h3>
              </div>
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="reject-category">
                    تصنيف سبب الرفض
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <select
                    id="reject-category"
                    className="t-input"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="">اختر التصنيف…</option>
                    <option value="price_over_budget">السعر أعلى من الميزانية</option>
                    <option value="other_resource">مورد آخر</option>
                    <option value="project_delayed">تأجيل المشروع</option>
                    <option value="specs_mismatch">مواصفات غير مطابقة</option>
                  </select>
                </div>
                <div className="t-field">
                  <label className="t-label" htmlFor="reject-reason">
                    سبب الرفض
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <textarea
                    id="reject-reason"
                    className="t-input t-textarea"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <button
                  type="button"
                  className="t-btn t-btn-danger"
                  disabled={reason.trim().length < 5 || !category || reject.isPending}
                  onClick={() => reject.mutate()}
                >
                  {reject.isPending ? 'جارٍ التسجيل…' : 'رفض بسبب مكتوب'}
                </button>
              </div>
              {(approve.isError || reject.isError) && (
                <p className="t-error">{errorMessage(approve.error ?? reject.error)}</p>
              )}
            </>
          )}
        </div>
      </div>

      {o.approval && (
        <div className="t-card">
          <div className="t-card-head">
            <h2 className="t-card-title">الدفعات</h2>
            <span className="t-card-meta">
              {o.payments.length === 1 ? 'دفعة واحدة' : `${o.payments.length} دفعات`}
            </span>
          </div>

          <div className="t-card-body">
            <div className="t-def">
              <div className="t-def-item">
                <span className="t-def-label">المبلغ المعتمد</span>
                <span className="t-def-value">
                  <span className="t-num">{formatMoney(approvedTotal)}</span> ر.س
                </span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">المحصّل</span>
                <span className="t-def-value">
                  <span className="t-num">{formatMoney(collected)}</span> ر.س
                </span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">المتبقي</span>
                <span className="t-def-value">
                  <span className="t-num">{formatMoney(remaining)}</span> ر.س
                </span>
              </div>
            </div>
          </div>

          {o.payments.length > 0 ? (
            <div className="t-table-wrap" style={{ maxHeight: 'none' }}>
              <table className="t-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">التاريخ</th>
                    <th scope="col">المبلغ</th>
                    <th scope="col">الطريقة</th>
                    <th scope="col" className="t-col-actions">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {o.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="t-cell-name" data-label="#">
                        {p.seq}
                      </td>
                      <td className="t-cell-date" data-label="التاريخ">
                        <span className="t-num">{formatDate(p.date)}</span>
                      </td>
                      <td className="t-cell-amount" data-label="المبلغ">
                        {formatMoney(p.amount)}
                      </td>
                      <td className="t-cell-meta" data-label="الطريقة">
                        {p.method}
                      </td>
                      <td className="t-cell-actions" data-label="إجراءات">
                        {deletePaymentId === p.id ? (
                          <div className="t-stack" style={{ gap: 'var(--space-2)' }}>
                            <input
                              className="t-input"
                              value={deleteReason}
                              onChange={(event) => setDeleteReason(event.target.value)}
                              placeholder="سبب الحذف (إلزامي)"
                              aria-label={`سبب حذف الدفعة ${p.seq}`}
                            />
                            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                              <button
                                type="button"
                                className="t-btn t-btn-danger t-btn-sm"
                                disabled={deleteReason.trim().length < 3 || deletePayment.isPending}
                                onClick={() => deletePayment.mutate()}
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                className="t-btn t-btn-ghost t-btn-sm"
                                onClick={() => {
                                  setDeletePaymentId(null);
                                  setDeleteReason('');
                                  deletePayment.reset();
                                }}
                              >
                                إلغاء
                              </button>
                            </div>
                            {deletePayment.isError && (
                              <span className="t-error" role="alert">
                                {errorMessage(deletePayment.error)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="t-btn t-btn-sm"
                            onClick={() => {
                              setDeletePaymentId(p.id);
                              setDeleteReason('');
                            }}
                          >
                            حذف
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="t-empty">
              <div className="t-empty-title">لم تُسجّل دفعات بعد</div>
              <div>سجّل الدفعة الأولى من النموذج أدناه، وسيظهر المحصّل والمتبقي هنا.</div>
            </div>
          )}

          <div className="t-card-section">
            <div className="t-card-section-head">
              <h3 className="t-card-section-title">تسجيل دفعة جديدة</h3>
              <span className="t-card-meta">
                المتبقي <span className="t-num">{formatMoney(remaining)}</span> ر.س
              </span>
            </div>
            <div className="t-form-grid">
              <div className="t-field">
                <label className="t-label" htmlFor="payment-amount">
                  المبلغ
                </label>
                <input
                  id="payment-amount"
                  className="t-input t-num"
                  dir="ltr"
                  inputMode="decimal"
                  value={payment.amount}
                  onChange={(e) => setPayment({ ...payment, amount: e.target.value })}
                />
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="payment-method">
                  طريقة التحصيل
                </label>
                <input
                  id="payment-method"
                  className="t-input"
                  value={payment.method}
                  onChange={(e) => setPayment({ ...payment, method: e.target.value })}
                />
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="payment-date">
                  التاريخ
                </label>
                <DateField
                  id="payment-date"
                  className="t-input"
                  dir="ltr"
                  value={payment.date}
                  onChange={(e) => setPayment({ ...payment, date: e.target.value })}
                />
              </div>
            </div>
            <div>
              <button
                type="button"
                className="t-btn t-btn-primary"
                disabled={!payment.amount || addPayment.isPending}
                onClick={() => addPayment.mutate()}
              >
                {addPayment.isPending ? 'جارٍ التسجيل…' : 'تسجيل دفعة'}
              </button>
            </div>
            {addPayment.isError && <p className="t-error">{errorMessage(addPayment.error)}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
