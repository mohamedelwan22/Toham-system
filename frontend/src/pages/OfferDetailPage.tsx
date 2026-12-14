import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { isOfferDecided } from '../lib/offerStatus';
import { formatDate, formatMoney, formatShortDate } from '../lib/format';
import StatusBadge from '../components/StatusBadge';
import DateField from '../components/DateField';
import Rule72Chip from '../components/Rule72Chip';
import MandatoryChip from '../components/MandatoryChip';
import '../styles/toham.css';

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
    district: { name: string };
    opportunity?: { id: string; name: string; status: string } | null;
  };
  serverNow?: string;
  deadlineAt?: string | null;
  remainingSeconds?: number | null;
  ruleHours?: number;
  followups: Array<{ id: string; seq: number; date: string; text: string }>;
  approval: { approvedAmount: string; installmentsCount: number; approvedAt: string } | null;
  rejectionCategory: string | null;
  payments: Array<{ id: string; seq: number; amount: string; date: string; method: string }>;
};

type OpportunityRef = {
  id: string;
  name: string;
  status: string;
  district: { name: string } | null;
  lead: { id: string } | null;
};

const REJECTION_CATEGORY_LABELS: Record<string, string> = {
  price_over_budget: 'السعر أعلى من الميزانية',
  other_resource: 'مورد آخر',
  project_delayed: 'تأجيل المشروع',
  specs_mismatch: 'مواصفات غير مطابقة',
};

const today = () => new Date().toISOString().slice(0, 10);

export default function OfferDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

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

  // GET /api/offers carries the lead and its district but no opportunity
  // reference, so the opportunity is resolved from the opportunities list
  // (20 rows per page, no leadId filter) over the first pages.
  const opportunity = useQuery({
    queryKey: ['opportunity-for-lead', offer.data?.lead.id],
    enabled: Boolean(offer.data?.lead.id),
    queryFn: async () => {
      for (let page = 1; page <= 5; page += 1) {
        const res = await api.get('/opportunities', { params: { status: 'all', page } });
        const data = res.data.data as { rows: OpportunityRef[]; pages: number };
        const match = data.rows.find((row) => row.lead?.id === offer.data?.lead.id);
        if (match) return match;
        if (page >= data.pages) break;
      }
      return null;
    },
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['offer', id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['offers'] });
    qc.invalidateQueries({ queryKey: ['opportunities'] });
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

  if (offer.isLoading) return <p className="t-hint">جارٍ التحميل…</p>;
  if (offer.error) return <p className="t-error">{errorMessage(offer.error)}</p>;
  if (!offer.data) return null;

  const o = offer.data;
  // العرض يتعرف باسم الفرصة، لا باسم العميل.
  const opportunityName =
    o.lead.opportunity?.name ?? opportunity.data?.name ?? o.lead.clientName;
  const opportunityStatus = o.lead.opportunity?.status ?? opportunity.data?.status ?? null;
  const opportunityOpen =
    opportunityStatus === 'opportunity' || opportunityStatus === 'lead';
  // العرض المعتمد أو المرفوض مقفول: مفيش متابعة مستحقة ولا فورم متابعة إلزامية.
  const decided = o.decided ?? isOfferDecided(o.status);
  const collected = o.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const approvedTotal = o.approval ? Number(o.approval.approvedAmount) : 0;
  const remaining = approvedTotal - collected;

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
        <Link to="/offers" style={{ color: 'var(--brand)', fontWeight: 700 }}>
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
            </div>
            <div className="t-def-item">
              <span className="t-def-label">الحي</span>
              <span className="t-def-value">{o.lead.district.name}</span>
            </div>
          </div>
          <p className="t-hint">
            {opportunityOpen ? (
              <Link
                to={`/opportunities?leadId=${o.lead.id}`}
                style={{ color: 'var(--brand)', fontWeight: 700 }}
              >
                الفرصة ما زالت في قائمة الفرص — افتحها
              </Link>
            ) : (
              'الفرصة انتقلت إلى العروض، ولم تعد تظهر في قائمة الفرص.'
            )}
          </p>
        </div>
      </div>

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
                  <th>المتابعة</th>
                  <th>التاريخ</th>
                  <th>النتيجة</th>
                </tr>
              </thead>
              <tbody>
                {o.followups.map((f) => (
                  <tr key={f.id}>
                    <td className="t-cell-nowrap" data-label="المتابعة">
                      <span className={f.seq <= 3 ? 't-badge t-badge-done' : 't-badge t-badge-brand'}>
                        {followupLabel(f.seq)}
                      </span>
                    </td>
                    <td className="t-cell-muted t-cell-nowrap" data-label="التاريخ">
                      <span className="t-num">{formatDate(f.date)}</span>
                    </td>
                    <td className="t-cell-block" data-label="النتيجة">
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
                        {REJECTION_CATEGORY_LABELS[o.rejectionCategory ?? ''] ?? 'غير محدد'}
                      </span>
                    </div>
                    <div className="t-def-item">
                      <span className="t-def-label">تاريخ القرار</span>
                      <span className="t-def-value t-num">{formatDate(o.closedAt)}</span>
                    </div>
                  </>
                )}
              </div>
              <p className="t-hint">القرار نهائي، ومينفعش يتغيّر من الشاشة.</p>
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
                    <th>#</th>
                    <th>التاريخ</th>
                    <th>المبلغ</th>
                    <th>الطريقة</th>
                  </tr>
                </thead>
                <tbody>
                  {o.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="t-cell-muted t-cell-num" data-label="#">
                        {p.seq}
                      </td>
                      <td className="t-cell-nowrap" data-label="التاريخ">
                        <span className="t-num">{formatDate(p.date)}</span>
                      </td>
                      <td className="t-cell-num t-cell-strong" data-label="المبلغ">
                        {formatMoney(p.amount)}
                      </td>
                      <td className="t-cell-muted" data-label="الطريقة">
                        {p.method}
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
