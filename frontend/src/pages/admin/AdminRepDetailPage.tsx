import { Fragment, useState } from 'react';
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
  districts: Array<{
    id: string;
    name: string;
    city: string;
    status: string;
    opportunities: number;
    leads: number;
  }>;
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

/** سلة المهملات: نفس رسم أيقونات الشاشة، عشان زر الإزالة يبان زر مش كلمة. */
const IconTrash = (): JSX.Element => (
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
    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M10 11v5M14 11v5" />
  </svg>
);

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
  const [districtFieldError, setDistrictFieldError] = useState<string | null>(null);
  const [addingDistrict, setAddingDistrict] = useState(false);
  // الحي اللي فاتح سؤاله في الجدول نفسه: التأكيد وسبب المنع بيظهروا تحت
  // سطره، جنب الزرار اللي داس عليه، مش في آخر الكارت بعيد عن عينه.
  const [openPanel, setOpenPanel] = useState<{ districtId: string; mode: 'remove' | 'reassign' } | null>(null);
  const [targetRepId, setTargetRepId] = useState('');
  const [districtError, setDistrictError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [districtFeedback, setDistrictFeedback] = useState('');

  const detail = useQuery({
    queryKey: ['rep', id],
    queryFn: async () => {
      const res = await api.get(`/reps/${id}`);
      return res.data.data as RepDetail;
    },
  });

  // قايمة المناديب لقايمة «تغيير المندوب».
  //
  // مفتاحها لوحده: '/reps' بيرجّع { year, month, reps }، وشاشة المناديب
  // واللوحة بيخزّنوا الرد كامل تحت ['reps']. لو الشاشة دي شاركتهم نفس المفتاح
  // وهرّجعت مصفوفة بس، الكاش بيبقى فيه شكلين لنفس المفتاح حسب مين فتح الأول،
  // والصفحة بتقع على `.filter` لما تلاقي object. فمفتاح مستقل، وقراءة متسامحة
  // مع الشكلين.
  const repsList = useQuery({
    queryKey: ['rep-options'],
    queryFn: async () => {
      const res = await api.get('/reps');
      const payload = res.data.data as
        | Array<{ id: string; name: string; status: string }>
        | { reps?: Array<{ id: string; name: string; status: string }> };
      if (Array.isArray(payload)) return payload;
      return payload?.reps ?? [];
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
      void queryClient.invalidateQueries({ queryKey: ['rep-options'] });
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
      void queryClient.invalidateQueries({ queryKey: ['rep-options'] });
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
      setRowError(null);
      setDistrictFeedback('');
    },
    onSuccess: async (_result, change) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['rep', id] }),
        queryClient.invalidateQueries({ queryKey: ['reps'] }),
        queryClient.invalidateQueries({ queryKey: ['rep-options'] }),
        queryClient.invalidateQueries({ queryKey: ['districts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['audit'] }),
      ]);
      if ('districtId' in change) {
        setOpenPanel(null);
        setDistrictFeedback('تمت إزالة الحي من أحياء المندوب، وسُجّلت الإزالة في سجل المندوب.');
      } else {
        setDistrictForm({ name: '', city: '' });
        setAddingDistrict(false);
        setDistrictFeedback('تمت إضافة الحي.');
      }
    },
    onError: (error, change) => {
      const message = errorMessage(error);
      if ('districtId' in change) setRowError(message);
      else setDistrictError(message);
    },
  });

  /**
   * نقل الحي لمندوب تاني. الخادم بيغيّر صاحب الحي بس؛ الفرص اللي اتسجلت قبل
   * النقل بتفضل باسم المندوب القديم، فأرقامه ما بتتغيّر.
   */
  const reassignDistrict = useMutation({
    mutationFn: async (change: { districtId: string; repId: string }) => {
      const res = await api.patch(`/districts/${change.districtId}/rep`, { repId: change.repId });
      return res.data.data as { id: string; repId: string; repName: string };
    },
    onMutate: () => {
      setDistrictError(null);
      setRowError(null);
      setDistrictFeedback('');
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['rep', id] }),
        queryClient.invalidateQueries({ queryKey: ['reps'] }),
        queryClient.invalidateQueries({ queryKey: ['rep-options'] }),
        queryClient.invalidateQueries({ queryKey: ['districts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['audit'] }),
      ]);
      setOpenPanel(null);
      setTargetRepId('');
      setDistrictFeedback(
        `تم نقل الحي إلى ${result.repName}. الفرص التي سُجلت قبل النقل بقيت باسم مندوبها السابق.`
      );
    },
    onError: (error) => setRowError(errorMessage(error)),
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

  const { rep, totals, target, period } = detail.data;
  // أي قايمة جاية من الخادم بتتقرأ كمصفوفة دايمًا: حقل null واحد كان بيوقع
  // الصفحة كلها وتطلع بيضاء من غير أي رسالة.
  const districts = detail.data.districts ?? [];
  const notes = detail.data.notes ?? [];
  const timeline = detail.data.timeline ?? [];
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
                  `إيقاف حساب «${rep.name}»؟ لن يستطيع الدخول بعد ذلك، وتبقى بياناته محفوظة وتظهر لك.`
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
          <span className="t-hint">{rep.status === 'active' ? 'يدخل ويعمل بشكل طبيعي' : 'الدخول مغلق، والبيانات محفوظة'}</span>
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
              setOpenPanel(null);
              setDistrictError(null);
              setDistrictFieldError(null);
              setDistrictFeedback('');
            }}>
              إضافة حي
            </button>
          ) : (
            <form className="t-form-grid" onSubmit={(event) => {
              event.preventDefault();
              if (updateDistrict.isPending) return;
              const name = districtForm.name.trim();
              const city = districtForm.city.trim();
              if (!name || !city) {
                setDistrictFieldError(!name ? 'اكتب اسم الحي أولًا.' : 'اكتب المدينة أولًا.');
                document.getElementById(!name ? 'rep-district-name' : 'rep-district-city')?.focus();
                return;
              }
              // الزر مش بيتقفل غير وقت الحفظ: الحقل الناقص بيقول اسمه بنفسه
              // عند الضغط، بدل ما الزر يبان ميت من غير سبب.
              setDistrictFieldError(null);
              updateDistrict.mutate({ name, city });
            }}>
              <div className="t-field">
                <label className="t-label" htmlFor="rep-district-name">اسم الحي</label>
                <input className="t-input" id="rep-district-name" value={districtForm.name}
                  onChange={(event) => {
                    setDistrictForm({ ...districtForm, name: event.target.value });
                    setDistrictFieldError(null);
                  }} />
              </div>
              <div className="t-field">
                <label className="t-label" htmlFor="rep-district-city">المدينة</label>
                <input className="t-input" id="rep-district-city" value={districtForm.city}
                  onChange={(event) => {
                    setDistrictForm({ ...districtForm, city: event.target.value });
                    setDistrictFieldError(null);
                  }} />
              </div>
              <div className="t-actions">
                <button type="submit" className="t-btn t-btn-primary" disabled={updateDistrict.isPending}>
                  {updateDistrict.isPending ? 'جارٍ الحفظ…' : 'حفظ الحي'}
                </button>
                <button type="button" className="t-btn" disabled={updateDistrict.isPending} onClick={() => {
                  setAddingDistrict(false);
                  setDistrictForm({ name: '', city: '' });
                  setDistrictError(null);
                  setDistrictFieldError(null);
                }}>إلغاء</button>
              </div>
            </form>
          )}
          {districtFieldError && (
            <div className="t-alert" role="alert">
              {districtFieldError}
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
                {districts.map((district) => {
                  const linkedText = [
                    district.opportunities > 0
                      ? counted(district.opportunities, 'فرصة واحدة', 'فرصتان', 'فرص', 'فرصة')
                      : null,
                    district.leads > 0
                      ? counted(
                          district.leads,
                          'عميل محتمل واحد',
                          'عميلان محتملان',
                          'عملاء محتملون',
                          'عميلًا محتملًا'
                        )
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' و');
                  const open = openPanel?.districtId === district.id;
                  const mode = open ? openPanel.mode : null;
                  const repOptions = Array.isArray(repsList.data) ? repsList.data : [];
                  const otherReps = repOptions.filter(
                    (option) => option.id !== rep.id && option.status === 'active'
                  );
                  return (
                    <Fragment key={district.id}>
                      <tr>
                        <td className="t-cell-name" data-label="الحي">
                          {district.name}
                        </td>
                        <td className="t-cell-muted" data-label="المدينة">
                          {district.city}
                        </td>
                        <td className="t-cell-status" data-label="الحالة">
                          <span
                            className={
                              district.status === 'completed' ? 't-badge t-badge-done' : 't-badge t-badge-brand'
                            }
                          >
                            {district.status === 'completed' ? 'مكتمل' : 'مستهدف'}
                          </span>
                        </td>
                        <td className="t-cell-amount" data-label="الفرص">
                          {formatCount(district.opportunities)}
                        </td>
                        {/* الإجراءين ظاهرين في كل سطر ومش مستخبيين ورا hover،
                            حتى لو الحي عليه فرص: الضغط بيفتح السؤال تحته مباشرة
                            ولا بيودّي حد لصفحة تانية. */}
                        <td className="t-cell-actions" data-label="الإجراءات">
                          <div className="t-row-actions">
                            <button
                              type="button"
                              className="t-btn t-btn-sm rep-district-reassign"
                              aria-expanded={open && mode === 'reassign'}
                              aria-controls={`rep-district-panel-${district.id}`}
                              title={`تغيير مندوب حي ${district.name}`}
                              disabled={updateDistrict.isPending || reassignDistrict.isPending}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setDistrictError(null);
                                setRowError(null);
                                setDistrictFeedback('');
                                setTargetRepId('');
                                setOpenPanel(
                                  open && mode === 'reassign'
                                    ? null
                                    : { districtId: district.id, mode: 'reassign' }
                                );
                              }}
                            >
                              تغيير المندوب
                            </button>
                            <button
                              type="button"
                              className="t-btn t-btn-danger t-btn-sm rep-district-remove"
                              aria-expanded={open && mode === 'remove'}
                              aria-controls={`rep-district-panel-${district.id}`}
                              aria-label={`إزالة حي ${district.name}`}
                              title={`إزالة حي ${district.name}`}
                              disabled={updateDistrict.isPending || reassignDistrict.isPending}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setDistrictError(null);
                                setRowError(null);
                                setDistrictFeedback('');
                                setOpenPanel(
                                  open && mode === 'remove' ? null : { districtId: district.id, mode: 'remove' }
                                );
                              }}
                            >
                              <IconTrash />
                              إزالة
                            </button>
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="rep-district-panel" id={`rep-district-panel-${district.id}`}>
                          <td colSpan={5}>
                            {mode === 'reassign' ? (
                              <div className="rep-district-panel-body">
                                <p className="rep-district-panel-title">
                                  نقل «{district.name}» إلى مندوب آخر
                                </p>
                                <p className="t-hint">
                                  الفرص التي سُجلت على {rep.name} تبقى باسمه، وأرقام الشهر الماضي
                                  لا تتغير. الفرص الجديدة وحدها هي التي تُحسب للمندوب الجديد.
                                </p>
                                {otherReps.length === 0 ? (
                                  <p className="t-hint">لا يوجد مندوب آخر في الشركة يمكن نقل الحي إليه.</p>
                                ) : (
                                  <div className="t-field">
                                    <label className="t-label" htmlFor={`rep-district-target-${district.id}`}>
                                      المندوب الجديد
                                    </label>
                                    <select
                                      className="t-input"
                                      id={`rep-district-target-${district.id}`}
                                      value={targetRepId}
                                      onChange={(event) => setTargetRepId(event.target.value)}
                                    >
                                      <option value="">اختر مندوبًا</option>
                                      {otherReps.map((option) => (
                                        <option key={option.id} value={option.id}>
                                          {option.name}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                                <div className="t-actions">
                                  <button
                                    type="button"
                                    className="t-btn t-btn-primary t-btn-sm"
                                    disabled={
                                      !targetRepId || otherReps.length === 0 || reassignDistrict.isPending
                                    }
                                    onClick={() =>
                                      reassignDistrict.mutate({ districtId: district.id, repId: targetRepId })
                                    }
                                  >
                                    {reassignDistrict.isPending ? 'جارٍ النقل…' : 'تأكيد النقل'}
                                  </button>
                                  <button
                                    type="button"
                                    className="t-btn t-btn-sm"
                                    disabled={reassignDistrict.isPending}
                                    onClick={() => {
                                      setOpenPanel(null);
                                      setTargetRepId('');
                                    }}
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="rep-district-panel-body">
                                <p className="rep-district-panel-title">
                                  إزالة «{district.name}» من أحياء {rep.name}؟
                                </p>
                                <p className="t-hint">
                                  يُزال الحي من قائمة أحياء المندوب ومن شاشة المهام الأسبوعية، ويُكتب سطر
                                  «إزالة حي» في سجل المندوب.
                                  {linkedText
                                    ? ` الفرص والعملاء الذين سُجلوا عليه (${linkedText}) سيبقون محفوظين باسم المندوب.`
                                    : ''}
                                </p>
                                <div className="t-actions">
                                  <button
                                    type="button"
                                    className="t-btn t-btn-danger t-btn-sm"
                                    disabled={updateDistrict.isPending}
                                    onClick={() => updateDistrict.mutate({ districtId: district.id })}
                                  >
                                    {updateDistrict.isPending ? 'جارٍ الإزالة…' : 'تأكيد الإزالة'}
                                  </button>
                                  <button
                                    type="button"
                                    className="t-btn t-btn-sm"
                                    disabled={updateDistrict.isPending}
                                    onClick={() => setOpenPanel(null)}
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              </div>
                            )}
                            {rowError && (
                              <div className="t-alert" role="alert">
                                {rowError}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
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
