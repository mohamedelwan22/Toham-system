import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api';
import { formatCount, formatDate, formatMoney, formatTime } from '../../lib/format';
import { counted } from '../../lib/count';
import '../../styles/toham.css';

type TimelineRow = {
  id: string;
  type: 'opportunity' | 'offer' | 'followup' | 'payment' | 'note' | 'approval' | 'audit';
  at: string;
  title: string;
  detail: string;
  dateOnly?: boolean;
  amount: number | null;
  status: string | null;
  by: string;
  refId: string;
};

type RepDetail = {
  rep: {
    id: string;
    name: string;
    phone: string;
    username: string;
    status: 'active' | 'disabled';
    createdAt: string;
  };
  period: { year: number; month: number; label: string };
  target: { amount: number | null; achieved: number; achievement: number | null };
  totals: {
    districts: number;
    opportunities: number;
    offers: number;
    approvedTotal: number;
    collectedTotal: number;
    remainingTotal: number;
    notes: number;
    followups: number;
    payments: number;
  };
  districts: Array<{ id: string; name: string; city: string; status: string; opportunities: number }>;
  notes: Array<{
    id: string;
    clientName: string;
    phone: string;
    requiredAction: string;
    reminderDate: string;
    status: string;
    by: string;
    offerNo: string | null;
  }>;
  timeline: TimelineRow[];
};

const TYPE_LABELS: Record<TimelineRow['type'], string> = {
  opportunity: 'فرصة',
  offer: 'عرض',
  followup: 'متابعة',
  payment: 'دفعة',
  note: 'ملاحظة',
  approval: 'اعتماد',
  audit: 'تدقيق',
};

const STATUS_LABELS: Record<string, string> = {
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  approved: 'معتمد',
  rejected: 'مرفوض',
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  upcoming: 'قادمة',
  due: 'مستحقة',
  late: 'متأخرة',
  done: 'منجزة',
  hide: 'إخفاء',
  show: 'إظهار',
  disable: 'إيقاف حساب',
  enable: 'تفعيل حساب',
  create: 'إنشاء',
  delete: 'حذف',
  set_target: 'تحديد مستهدف',
  reset_password: 'تغيير كلمة مرور',
};

const badgeClass = (status: string): string => {
  if (['approved', 'done', 'enable'].includes(status)) return 't-badge t-badge-done';
  if (['rejected', 'late', 'disable', 'delete'].includes(status)) return 't-badge t-badge-late';
  if (['sent', 'followup_1', 'followup_2', 'followup_3', 'due'].includes(status)) {
    return 't-badge t-badge-upcoming';
  }
  return 't-badge t-badge-brand';
};

/**
 * غرفة التحكم في مندوب واحد.
 *
 * المدير يفتح مندوبًا فيرى كل ما عمله بتفاصيله: الفرص والعروض والمتابعات
 * والدفعات والملاحظات، كل سطر بمَن عمله ووقته. ومن هنا يوقف الحساب أو يعيده،
 * ويضع مستهدف الشهر الذي يراه المندوب في لوحته.
 */
export default function AdminRepDetailPage(): JSX.Element {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | TimelineRow['type']>('all');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [targetSaved, setTargetSaved] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [districtForm, setDistrictForm] = useState({ name: '', city: '' });
  const [addingDistrict, setAddingDistrict] = useState(false);
  const [removingDistrict, setRemovingDistrict] = useState<RepDetail['districts'][number] | null>(null);
  const [districtError, setDistrictError] = useState<string | null>(null);
  const [districtFeedback, setDistrictFeedback] = useState('');

  const detail = useQuery({
    queryKey: ['rep', id],
    queryFn: async () => {
      const res = await api.get(`/reps/${id}`);
      return res.data.data as RepDetail;
    },
  });

  const setTarget = useMutation({
    mutationFn: async (amount: number) => {
      const period = detail.data!.period;
      const res = await api.put(`/reps/${id}/target`, {
        year: period.year,
        month: period.month,
        amount,
      });
      return res.data.data as { amount: number };
    },
    onSuccess: () => {
      setTargetSaved(true);
      setTargetError(null);
      void queryClient.invalidateQueries({ queryKey: ['rep', id] });
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (error) => setTargetError(errorMessage(error)),
  });

  const setStatus = useMutation({
    mutationFn: async (status: 'active' | 'disabled') => {
      const res = await api.patch(`/reps/${id}/status`, { status });
      return res.data.data as { status: string };
    },
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['rep', id] });
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  const updateDistrict = useMutation({
    mutationFn: async (change: { name: string; city: string } | { districtId: string }) => {
      if ('districtId' in change) {
        await api.delete(`/districts/${change.districtId}`);
      } else {
        await api.post('/districts', { ...change, repId: id });
      }
    },
    onMutate: () => {
      setDistrictError(null);
      setDistrictFeedback('');
    },
    onSuccess: async (_result, change) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['rep', id] }),
        queryClient.invalidateQueries({ queryKey: ['reps'] }),
        queryClient.invalidateQueries({ queryKey: ['districts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['audit'] }),
      ]);
      if ('districtId' in change) {
        setRemovingDistrict(null);
        setDistrictFeedback('تمت إزالة الحي.');
      } else {
        setDistrictForm({ name: '', city: '' });
        setAddingDistrict(false);
        setDistrictFeedback('تمت إضافة الحي.');
      }
    },
    onError: (error) => setDistrictError(errorMessage(error)),
  });

  if (detail.isLoading) {
    return (
      <div className="t-page" aria-busy="true">
        <div className="t-header">
          <h1 className="t-title">غرفة التحكم</h1>
        </div>
        <div className="t-empty">جارٍ التحميل…</div>
      </div>
    );
  }

  if (detail.isError || !detail.data) {
    return (
      <div className="t-page">
        <div className="t-alert" role="alert">
          {errorMessage(detail.error)}
        </div>
        <Link className="t-btn" to="/admin/reps">
          رجوع إلى المناديب
        </Link>
      </div>
    );
  }

  const { rep, totals, target, period, districts, notes, timeline } = detail.data;
  const rows = filter === 'all' ? timeline : timeline.filter((row) => row.type === filter);
  const targetValue = target.amount ?? 0;
  const progress = target.achievement === null ? 0 : Math.max(0, Math.min(target.achievement, 100));

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">{rep.name}</h1>
          <p className="t-sub">
            <span dir="ltr">{rep.username}</span> · <span dir="ltr">{rep.phone}</span> · أُنشئ في{' '}
            {formatDate(rep.createdAt)}
          </p>
        </div>
        <div className="t-actions">
          <Link className="t-btn" to="/admin/reps">
            كل المناديب
          </Link>
          <button
            type="button"
            className={`t-btn ${rep.status === 'active' ? 't-btn-danger' : 't-btn-primary'}`}
            onClick={() => {
              const next = rep.status === 'active' ? 'disabled' : 'active';
              if (
                next === 'disabled' &&
                !window.confirm(
                  `إيقاف حساب «${rep.name}»؟ لن يستطيع الدخول بعدها، وبياناته تبقى محفوظة وتظهر لك.`
                )
              ) {
                return;
              }
              setStatus.mutate(next);
            }}
            disabled={setStatus.isPending}
          >
            {rep.status === 'active' ? 'إيقاف الحساب' : 'تفعيل الحساب'}
          </button>
        </div>
      </div>

      {actionError && (
        <div className="t-alert" role="alert">
          {actionError}
        </div>
      )}

      <div className="t-kpi-grid t-kpi-grid--auto">
        <div className="t-card t-kpi">
          <span className="t-label">الحالة</span>
          <span className="t-def-value">
            {rep.status === 'active' ? (
              <span className="t-badge t-badge-done">نشط</span>
            ) : (
              <span className="t-badge t-badge-late">موقوف</span>
            )}
          </span>
          <span className="t-hint">{rep.status === 'active' ? 'يدخل ويعمل عادي' : 'الدخول مغلق، والبيانات محفوظة'}</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">معتمد (كل الفترات)</span>
          <span className="t-def-value t-num">{formatMoney(totals.approvedTotal)}</span>
          <span className="t-hint">محصّل {formatMoney(totals.collectedTotal)}</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">متبقٍ على التحصيل</span>
          <span className="t-def-value t-num">{formatMoney(totals.remainingTotal)}</span>
          <span className="t-hint">{counted(totals.payments, 'دفعة واحدة', 'دفعتان', 'دفعات', 'دفعة')} مسجّلة</span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">العمل الميداني</span>
          <span className="t-def-value t-num">{formatCount(totals.opportunities)}</span>
          <span className="t-hint">
            {counted(totals.opportunities, 'فرصة واحدة', 'فرصتان', 'فرص', 'فرصة')} ·{' '}
            {counted(totals.districts, 'حي واحد', 'حيان', 'أحياء', 'حيًا')} ·{' '}
            {counted(totals.offers, 'عرض واحد', 'عرضان', 'عروض', 'عرضًا')}
          </span>
        </div>
        <div className="t-card t-kpi">
          <span className="t-label">المتابعات والملاحظات</span>
          <span className="t-def-value t-num">{formatCount(totals.followups)}</span>
          <span className="t-hint">
            {counted(totals.followups, 'متابعة واحدة', 'متابعتان', 'متابعات', 'متابعة')} ·{' '}
            {counted(totals.notes, 'ملاحظة واحدة', 'ملاحظتان', 'ملاحظات', 'ملاحظة')}
          </span>
        </div>
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">مستهدف {period.label}</h2>
          <span className="t-card-meta">
            {target.amount === null ? 'لا يوجد مستهدف' : `نسبة الإنجاز ${target.achievement ?? 0}%`}
          </span>
        </div>
        <div className="t-card-body">
          <div className="t-def">
            <div className="t-def-item">
              <span className="t-def-label">المستهدف</span>
              <span className="t-def-value t-num">
                {target.amount === null ? '—' : formatMoney(target.amount)}
              </span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">المنجز هذا الشهر</span>
              <span className="t-def-value t-num">{formatMoney(target.achieved)}</span>
            </div>
            <div className="t-def-item">
              <span className="t-def-label">المتبقي للمستهدف</span>
              <span className="t-def-value t-num">
                {target.amount === null ? '—' : formatMoney(Math.max(targetValue - target.achieved, 0))}
              </span>
            </div>
          </div>

          {target.amount !== null && (
            <div
              role="progressbar"
              aria-valuenow={Math.min(target.achievement ?? 0, 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="نسبة الإنجاز من المستهدف"
              style={{
                display: 'flex',
                // RTL: the row starts at the right edge, so the achieved share
                // grows from right to left, the way the reader counts.
                flexDirection: 'row',
                marginBlock: 'var(--space-3)',
                blockSize: 10,
                borderRadius: 999,
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                overflow: 'hidden',
              }}
            >
              <span
                style={{
                  display: 'block',
                  blockSize: '100%',
                  flex: `0 0 ${progress}%`,
                  background: 'var(--brand)',
                }}
              />
            </div>
          )}

          <form
            className="t-form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const amount = Number(targetAmount);
              if (!Number.isFinite(amount) || amount < 0) {
                setTargetError('اكتب مبلغًا صحيحًا');
                return;
              }
              setTargetSaved(false);
              setTarget.mutate(amount);
            }}
          >
            <div className="t-field">
              <label className="t-label" htmlFor="target-amount">
                مستهدف {period.label} (ر.س)
              </label>
              <input
                id="target-amount"
                className={`t-input${targetError ? ' t-input-invalid' : ''}`}
                inputMode="numeric"
                dir="ltr"
                placeholder={target.amount === null ? '600000' : String(target.amount)}
                value={targetAmount}
                onChange={(event) => {
                  setTargetAmount(event.target.value);
                  setTargetSaved(false);
                  setTargetError(null);
                }}
                aria-invalid={Boolean(targetError)}
                aria-describedby={targetError ? 'target-error' : 'target-hint'}
              />
              {targetError ? (
                <span className="t-field-error" id="target-error">
                  {targetError}
                </span>
              ) : (
                <span className="t-hint" id="target-hint">
                  يظهر للمندوب في لوحته مقابل ما حققه. المستهدف لكل شهر على حدة.
                </span>
              )}
            </div>
            <div className="t-field" style={{ alignSelf: 'end', justifySelf: 'start' }}>
              <button type="submit" className="t-btn t-btn-primary" disabled={setTarget.isPending}>
                {setTarget.isPending ? 'جارٍ الحفظ…' : 'حفظ المستهدف'}
              </button>
              {targetSaved && (
                <span className="t-hint" role="status">
                  تم الحفظ وظهر في لوحة المندوب.
                </span>
              )}
            </div>
          </form>
        </div>
      </div>

      <section className="t-card" aria-labelledby="rep-districts-title">
        <div className="t-card-head">
          <h2 className="t-card-title" id="rep-districts-title">أحياء المندوب</h2>
          <span className="t-card-meta">
            {counted(districts.length, 'حي واحد', 'حيان', 'أحياء', 'حيًا')}
          </span>
        </div>
        <div className="t-card-body">
          {!addingDistrict ? (
            <button type="button" className="t-btn t-btn-primary" disabled={updateDistrict.isPending} onClick={() => {
              setAddingDistrict(true);
              setRemovingDistrict(null);
              setDistrictError(null);
              setDistrictFeedback('');
            }}>
              إضافة حي
            </button>
          ) : (
            <form className="t-form-grid" onSubmit={(event) => {
              event.preventDefault();
              if (districtForm.name.trim() && districtForm.city.trim() && !updateDistrict.isPending) {
                updateDistrict.mutate({ name: districtForm.name.trim(), city: districtForm.city.trim() });
              }
            }}>
              <div className="t-field">
                <label className="t-label" htmlFor="rep-district-name">اسم الحي</label>
                <input className="t-input" id="rep-district-name" value={districtForm.name} required
                  onChange={(event) => setDistrictForm({ ...districtForm, name: event.target.value })} />
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="rep-district-city">المدينة</label>
                <input className="t-input" id="rep-district-city" value={districtForm.city} required
                  onChange={(event) => setDistrictForm({ ...districtForm, city: event.target.value })} />
              </div>
              <div className="t-actions">
                <button type="submit" className="t-btn t-btn-primary"
                  disabled={updateDistrict.isPending || !districtForm.name.trim() || !districtForm.city.trim()}>
                  {updateDistrict.isPending ? 'جارٍ الحفظ…' : 'حفظ الحي'}
                </button>
                <button type="button" className="t-btn" disabled={updateDistrict.isPending} onClick={() => {
                  setAddingDistrict(false);
                  setDistrictForm({ name: '', city: '' });
                  setDistrictError(null);
                }}>إلغاء</button>
              </div>
            </form>
          )}
          {removingDistrict && (
            <div className="t-field">
              <p>إزالة حي «{removingDistrict.name}» من أحياء المندوب؟</p>
              <div className="t-actions">
                <button type="button" className="t-btn t-btn-danger" disabled={updateDistrict.isPending}
                  onClick={() => updateDistrict.mutate({ districtId: removingDistrict.id })}>
                  {updateDistrict.isPending ? 'جارٍ الإزالة…' : 'تأكيد الإزالة'}
                </button>
                <button type="button" className="t-btn" disabled={updateDistrict.isPending} onClick={() => {
                  setRemovingDistrict(null);
                  setDistrictError(null);
                }}>إلغاء</button>
              </div>
            </div>
          )}
          {districtError && <div className="t-alert" role="alert">{districtError}</div>}
          {districtFeedback && <p className="t-hint" role="status">{districtFeedback}</p>}
        </div>
        {districts.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا أحياء مسندة</div>
            <div>يمكنك إضافة حي للمندوب من الزر بالأعلى.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">الحي</th>
                  <th scope="col">المدينة</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">الفرص</th>
                  <th scope="col">الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {districts.map((district) => (
                  <tr key={district.id}>
                    <td className="t-cell-name" data-label="الحي">
                      {district.name}
                    </td>
                    <td className="t-cell-muted" data-label="المدينة">
                      {district.city}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <span className={district.status === 'completed' ? 't-badge t-badge-done' : 't-badge t-badge-brand'}>
                        {district.status === 'completed' ? 'مكتمل' : 'مستهدف'}
                      </span>
                    </td>
                    <td className="t-cell-amount" data-label="الفرص">
                      {formatCount(district.opportunities)}
                    </td>
                    <td data-label="الإجراءات">
                      {district.opportunities > 0 ? (
                        <span className="t-hint">مرتبط بفرص</span>
                      ) : (
                        <button type="button" className="t-btn t-btn-danger" aria-label={`إزالة حي ${district.name}`}
                          disabled={updateDistrict.isPending} onClick={() => {
                            setRemovingDistrict(district);
                            setAddingDistrict(false);
                            setDistrictError(null);
                            setDistrictFeedback('');
                          }}>
                          إزالة
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">ملاحظات المندوب</h2>
          <span className="t-card-meta">
            {counted(notes.length, 'ملاحظة واحدة', 'ملاحظتان', 'ملاحظات', 'ملاحظة')}
          </span>
        </div>
        {notes.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا ملاحظات</div>
            <div>الملاحظات هي تذكيرات المندوب لنفسه على عميل أو عرض.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">المطلوب</th>
                  <th scope="col">التاريخ</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">العرض</th>
                </tr>
              </thead>
              <tbody>
                {notes.map((note) => (
                  <tr key={note.id}>
                    <td className="t-cell-name" data-label="العميل">
                      {note.clientName}
                    </td>
                    <td className="t-cell-muted" data-label="المطلوب">
                      {note.requiredAction}
                    </td>
                    <td className="t-cell-date" data-label="التاريخ">
                      {formatDate(note.reminderDate)}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <span className={badgeClass(note.status)}>{STATUS_LABELS[note.status] ?? note.status}</span>
                    </td>
                    <td className="t-cell-muted" data-label="العرض">
                      {note.offerNo ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">سجل المندوب</h2>
          <span className="t-card-meta">{formatCount(rows.length)} حركة</span>
        </div>
        <div className="t-card-body">
          <div className="t-field" style={{ maxWidth: 260 }}>
            <label className="t-label" htmlFor="timeline-filter">
              نوع الحركة
            </label>
            <select
              id="timeline-filter"
              className="t-input"
              value={filter}
              onChange={(event) => setFilter(event.target.value as typeof filter)}
            >
              <option value="all">كل الحركات</option>
              <option value="opportunity">الفرص</option>
              <option value="offer">العروض</option>
              <option value="followup">المتابعات</option>
              <option value="payment">الدفعات</option>
              <option value="approval">الاعتمادات</option>
              <option value="note">الملاحظات</option>
              <option value="audit">التعديلات</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا حركة من هذا النوع</div>
            <div>غيّر النوع لعرض بقية السجل.</div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">النوع</th>
                  <th scope="col">الحركة</th>
                  <th scope="col">التفاصيل</th>
                  <th scope="col">المبلغ</th>
                  <th scope="col">بواسطة</th>
                  <th scope="col">الوقت</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="t-cell-status" data-label="النوع">
                      <span
                        className={
                          row.type === 'payment' || row.type === 'approval'
                            ? 't-badge t-badge-done'
                            : row.type === 'audit'
                              ? 't-badge t-badge-late'
                              : 't-badge t-badge-brand'
                        }
                      >
                        {TYPE_LABELS[row.type]}
                      </span>
                    </td>
                    <td className="t-cell-name" data-label="الحركة">
                      {row.title}
                      {row.status && (
                        <div className="t-hint">{STATUS_LABELS[row.status] ?? row.status}</div>
                      )}
                    </td>
                    <td className="t-cell-muted" data-label="التفاصيل">
                      {row.detail}
                    </td>
                    <td className="t-cell-amount" data-label="المبلغ">
                      {row.amount === null ? '—' : formatMoney(row.amount)}
                    </td>
                    <td className="t-cell-muted" data-label="بواسطة">
                      {row.by}
                    </td>
                    <td className="t-cell-date" data-label="الوقت">
                      {formatDate(row.at)}
                      {row.dateOnly ? '' : ` ${formatTime(row.at)}`}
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
