import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import { isOfferDecided } from '../lib/offerStatus';
import StatusBadge from '../components/StatusBadge';
import DateField from '../components/DateField';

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
  decided: boolean;
  nextSeq: number | null;
  lead: {
    id: string;
    clientName: string;
    phone: string;
    districtId: string;
    district: { name: string };
  };
  followups: Array<{ id: string; seq: number; date: string; text: string }>;
  approval: { approvedAmount: string; installmentsCount: number; approvedAt: string } | null;
  rejectionCategory: string | null;
  payments: Array<{ id: string; seq: number; amount: string; date: string; method: string }>;
};

type OpportunityRef = {
  id: string;
  name: string;
  district: { name: string } | null;
  lead: { id: string } | null;
};

const money = (v: string | number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(v));

const REJECTION_CATEGORY_LABELS: Record<string, string> = {
  price_over_budget: 'السعر أعلى من الميزانية',
  other_resource: 'مورد آخر',
  project_delayed: 'تأجيل المشروع',
  specs_mismatch: 'مواصفات غير مطابقة',
};

export default function OfferDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const [text, setText] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState('');
  const [approvedAmount, setApprovedAmount] = useState('');
  const [installments, setInstallments] = useState('3');
  const [payment, setPayment] = useState({
    amount: '',
    method: 'تحويل بنكي',
    date: new Date().toISOString().slice(0, 10),
  });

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

  if (offer.isLoading) return <p className="page-lead">جارٍ التحميل…</p>;
  if (offer.error) return <p className="err">{errorMessage(offer.error)}</p>;
  if (!offer.data) return null;

  const o = offer.data;
  // العرض المعتمد أو المرفوض مقفول: مفيش متابعة مستحقة ولا فورم متابعة.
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

  return (
    <>
      <nav aria-label="مسار الصفحة" className="t-hint" style={{ marginBottom: 4 }}>
        <Link to="/offers" style={{ color: 'var(--brand)', fontWeight: 700 }}>
          عروض السعر
        </Link>
        <span> / </span>
        <span>{o.offerNo}</span>
      </nav>

      <h1 className="page-title">{o.lead.clientName}</h1>
      <p className="page-lead">
        {o.offerNo} · أُرسل{' '}
        {o.sentAt ? new Date(o.sentAt).toLocaleDateString('ar-EG') : 'لم يُرسل بعد'} · قيمة العرض{' '}
        {money(o.amount)} ر.س
      </p>

      <p className="t-hint" style={{ marginBottom: 16 }}>
        الفرصة:{' '}
        {opportunity.data ? (
          <Link
            to={`/opportunities?leadId=${o.lead.id}`}
            style={{ color: 'var(--brand)', fontWeight: 700 }}
          >
            {opportunity.data.name} · {o.lead.district.name}
          </Link>
        ) : (
          <Link to="/opportunities" style={{ color: 'var(--brand)', fontWeight: 700 }}>
            {o.lead.district.name} · قائمة الفرص
          </Link>
        )}
      </p>

      {!decided && o.reminderDue && (
        <div className="alert">
          <div>
            <b>مرت {o.elapsedHours} ساعة دون تسجيل متابعة</b>
            <p>سجل نتيجة المتابعة الآن أو حوّل العرض إلى رفض بسبب مكتوب.</p>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>المتابعات</h2>
          <StatusBadge status={o.status} />
          <span className="chip">
            المتبقي الإلزامي: {o.mandatoryRemaining} · المنقضي: {o.elapsedHours ?? '—'} ساعة
          </span>
        </div>

        <div className="stepper">
          {steps.map((seq) => {
            const done = o.followups.find((f) => f.seq === seq);
            const isNext = !decided && !done && seq === o.nextSeq;
            return (
              <div key={seq} className={`step ${done ? 'done' : isNext ? 'now' : ''}`}>
                <div className="dot">{done ? '✓' : seq}</div>
                <b>{followupLabel(seq)}</b>
                <span>
                  {done
                    ? new Date(done.date).toLocaleDateString('ar-EG')
                    : isNext
                      ? 'مستحقة الآن'
                      : seq <= 3
                        ? `تُفتح بعد تسجيل ${seq - 1}`
                        : 'إضافية'}
                </span>
              </div>
            );
          })}
          <div className={`step ${o.approval || o.status === 'rejected' ? 'done' : ''}`}>
            <div className="dot">{o.approval ? '✓' : '↦'}</div>
            <b>القرار</b>
            <span>تعميد أو رفض بسبب مكتوب</span>
          </div>
        </div>

        {o.followups.length > 0 && (
          <div style={{ padding: '0 18px 18px', display: 'grid', gap: 8 }}>
            <div className="t-label">سجل المتابعات</div>
            {o.followups.map((f) => (
              <div key={f.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                <span className="chip">{followupLabel(f.seq)}</span>
                <span className="t-hint t-cell-nowrap">
                  {new Date(f.date).toLocaleDateString('ar-EG')}
                </span>
                <span>{f.text}</span>
              </div>
            ))}
          </div>
        )}

        {decided ? (
          <p className="t-hint" style={{ padding: '0 18px 18px' }}>
            العرض {o.status === 'approved' ? 'معتمد' : 'مرفوض'} — القرار اتاخد، مفيش متابعات مطلوبة
            بعد كده.
          </p>
        ) : !o.sentAt ? (
          <div style={{ padding: '0 18px 18px' }}>
            <button className="btn btn-primary" onClick={() => send.mutate()}>
              تم إرسال العرض
            </button>
          </div>
        ) : (
          <div
            style={{ padding: 18, borderTop: '1px solid var(--border)', display: 'grid', gap: 12 }}
          >
            <div className="field">
              <label>نتيجة المتابعة</label>
              <textarea
                rows={3}
                placeholder="اكتب ما قاله العميل بالضبط…"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <div className="field" style={{ maxWidth: 190 }}>
              <label>تاريخ المتابعة</label>
              <DateField value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 9 }}>
              <button
                className="btn btn-primary"
                disabled={followup.isPending || text.trim().length === 0}
                onClick={() => followup.mutate()}
              >
                {o.nextSeq !== null && o.nextSeq > 3 ? 'إضافة متابعة' : 'تسجيل المتابعة'}
              </button>
            </div>
            {followup.isError && <p className="err">{errorMessage(followup.error)}</p>}
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>القرار</h2>
        </div>
        <div style={{ padding: 18, display: 'grid', gap: 14 }}>
          {decided ? (
            <div style={{ display: 'grid', gap: 6 }}>
              {o.approval ? (
                <p>
                  <b>معتمد</b> بمبلغ {money(o.approval.approvedAmount)} ر.س على{' '}
                  {o.approval.installmentsCount} دفعات · تاريخ القرار{' '}
                  {new Date(o.approval.approvedAt).toLocaleDateString('ar-EG')}
                </p>
              ) : (
                <p>
                  <b>مرفوض</b> · تصنيف السبب:{' '}
                  {REJECTION_CATEGORY_LABELS[o.rejectionCategory ?? ''] ?? 'غير محدد'}
                </p>
              )}
              <p className="t-hint">القرار نهائي، ومينفعش يتغيّر من الشاشة.</p>
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gap: 12,
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                }}
              >
                <div className="field">
                  <label>المبلغ المعتمد</label>
                  <input
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    placeholder={o.amount}
                  />
                </div>
                <div className="field">
                  <label>عدد الدفعات</label>
                  <input value={installments} onChange={(e) => setInstallments(e.target.value)} />
                </div>
                <button
                  className="btn btn-primary"
                  style={{ alignSelf: 'end', justifySelf: 'end' }}
                  disabled={!approvedAmount || approve.isPending}
                  onClick={() => approve.mutate()}
                >
                  تعميد
                </button>
              </div>

              <div className="field">
                <label>تصنيف سبب الرفض (إلزامي)</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">اختر التصنيف…</option>
                  <option value="price_over_budget">السعر أعلى من الميزانية</option>
                  <option value="other_resource">مورد آخر</option>
                  <option value="project_delayed">تأجيل المشروع</option>
                  <option value="specs_mismatch">مواصفات غير مطابقة</option>
                </select>
              </div>
              <div className="field">
                <label>سبب الرفض (إلزامي عند الرفض)</label>
                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <div>
                <button
                  className="btn btn-ghost"
                  disabled={reason.trim().length < 5 || !category || reject.isPending}
                  onClick={() => reject.mutate()}
                >
                  رفض بسبب مكتوب
                </button>
              </div>
              {(approve.isError || reject.isError) && (
                <p className="err">{errorMessage(approve.error ?? reject.error)}</p>
              )}
            </>
          )}
        </div>
      </div>

      {o.approval && (
        <div className="card">
          <div className="card-head">
            <h2>الدفعات</h2>
            <span className="chip">
              محصل {money(collected)} · متبقي {money(remaining)} ر.س
            </span>
          </div>
          {o.payments.length > 0 && (
            <table>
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
                    <td>{p.seq}</td>
                    <td>{new Date(p.date).toLocaleDateString('ar-EG')}</td>
                    <td className="cell-strong">{money(p.amount)}</td>
                    <td>{p.method}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div
            style={{
              padding: 18,
              display: 'grid',
              gap: 12,
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            }}
          >
            <div className="field">
              <label>المبلغ</label>
              <input
                value={payment.amount}
                onChange={(e) => setPayment({ ...payment, amount: e.target.value })}
              />
            </div>
            <div className="field">
              <label>طريقة التحصيل</label>
              <input
                value={payment.method}
                onChange={(e) => setPayment({ ...payment, method: e.target.value })}
              />
            </div>
            <div className="field">
              <label>التاريخ</label>
              <DateField
                value={payment.date}
                onChange={(e) => setPayment({ ...payment, date: e.target.value })}
              />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <button
                className="btn btn-primary"
                disabled={!payment.amount || addPayment.isPending}
                onClick={() => addPayment.mutate()}
              >
                تسجيل دفعة
              </button>
            </div>
            {addPayment.isError && <p className="err">{errorMessage(addPayment.error)}</p>}
          </div>
        </div>
      )}
    </>
  );
}
