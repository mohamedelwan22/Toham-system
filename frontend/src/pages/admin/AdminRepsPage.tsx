import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { api, errorMessage } from '../../lib/api';
import { formatCount, formatDate, formatMoney } from '../../lib/format';
import { counted } from '../../lib/count';
import { PHONE_INVALID_MESSAGE, normalizeSaudiPhone, validateSaudiPhone } from '../../lib/zodSchema';
import '../../styles/toham.css';

type RepRow = {
  id: string;
  name: string;
  phone: string;
  username: string;
  status: 'active' | 'disabled';
  createdAt: string;
  districts: number;
  opportunities: number;
  offers: number;
  approvedTotal: number;
  collectedTotal: number;
  targetAmount: number | null;
  achievedThisMonth: number;
  achievement: number | null;
};

type RepsPayload = { year: number; month: number; reps: RepRow[] };

const createSchema = z.object({
  name: z.string().trim().min(1, 'اسم المندوب مطلوب'),
  phone: z
    .string()
    .trim()
    .min(1, 'رقم الجوال مطلوب')
    .refine((value) => validateSaudiPhone(value) !== null, PHONE_INVALID_MESSAGE),
  username: z
    .string()
    .trim()
    .min(3, 'اسم الدخول لازم ٣ أحرف على الأقل')
    .max(32, 'اسم الدخول أطول من المسموح')
    .regex(/^[a-z0-9._-]+$/i, 'اسم الدخول بحروف إنجليزية أو أرقام أو . _ - فقط'),
  password: z.string().min(8, 'كلمة المرور لازم ٨ أحرف على الأقل'),
  city: z.string().trim(),
  districts: z.string().trim(),
  targetAmount: z.string().trim(),
});

type CreateValues = z.infer<typeof createSchema>;
type CreateErrors = Partial<Record<keyof CreateValues, string>>;

const FIELD_IDS: Record<keyof CreateValues, string> = {
  name: 'rep-name',
  phone: 'rep-phone',
  username: 'rep-username',
  password: 'rep-password',
  city: 'rep-city',
  districts: 'rep-districts',
  targetAmount: 'rep-target',
};

const emptyValues: CreateValues = {
  name: '',
  phone: '',
  username: '',
  password: '',
  city: 'الرياض',
  districts: '',
  targetAmount: '',
};

const IconPlus = () => (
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
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const IconX = () => (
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
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

const StatusPill = ({ status }: { status: RepRow['status'] }): JSX.Element =>
  status === 'active' ? (
    <span className="t-badge t-badge-done">نشط</span>
  ) : (
    <span className="t-badge t-badge-late">موقوف</span>
  );

/** «٥ أحياء · ١٢ فرصة» — the two counts the row is read for, in one cell. */
const countText = (rep: RepRow): string =>
  `${counted(rep.districts, 'حي واحد', 'حيان', 'أحياء', 'حيًا')} · ${counted(
    rep.opportunities,
    'فرصة واحدة',
    'فرصتان',
    'فرص',
    'فرصة'
  )}`;

export default function AdminRepsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [values, setValues] = useState<CreateValues>(emptyValues);
  const [errors, setErrors] = useState<CreateErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [created, setCreated] = useState<{ name: string; username: string } | null>(null);
  const [resetFor, setResetFor] = useState<RepRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['reps'],
    queryFn: async () => {
      const res = await api.get('/reps');
      return res.data.data as RepsPayload;
    },
  });

  const create = useMutation({
    mutationFn: async (payload: CreateValues) => {
      const districts = payload.districts
        .split(/[،,]/)
        .map((name) => name.trim())
        .filter(Boolean);
      const target = payload.targetAmount === '' ? undefined : Number(payload.targetAmount);
      const res = await api.post('/reps', {
        name: payload.name.trim(),
        phone: normalizeSaudiPhone(payload.phone),
        username: payload.username.trim(),
        password: payload.password,
        city: payload.city.trim() || undefined,
        districts,
        targetAmount: target,
      });
      return res.data.data as { id: string; name: string; username: string };
    },
    onSuccess: (data) => {
      setCreated({ name: data.name, username: data.username });
      setValues(emptyValues);
      setErrors({});
      setShowForm(false);
      setShowPassword(false);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
  });

  // T050 / T051 — إيقاف الحساب وإعادته. الإيقاف يُغلق الدخول فورًا ويحفظ البيانات.
  const setStatus = useMutation({
    mutationFn: async ({ rep, status }: { rep: RepRow; status: RepRow['status'] }) => {
      const res = await api.patch(`/reps/${rep.id}/status`, { status });
      return res.data.data as { id: string; status: RepRow['status'] };
    },
    onSuccess: () => {
      setRowError(null);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (error) => setRowError(errorMessage(error)),
  });

  const resetPassword = useMutation({
    mutationFn: async ({ rep, password }: { rep: RepRow; password: string }) => {
      const res = await api.post(`/reps/${rep.id}/password`, { password });
      return res.data.data as { id: string };
    },
    onSuccess: () => {
      setResetFor(null);
      setNewPassword('');
      setResetError(null);
      void queryClient.invalidateQueries({ queryKey: ['reps'] });
    },
    onError: (error) => setResetError(errorMessage(error)),
  });

  const toggleStatus = (rep: RepRow): void => {
    const next = rep.status === 'active' ? 'disabled' : 'active';
    if (next === 'disabled') {
      const ok = window.confirm(
        `إيقاف حساب «${rep.name}»؟ لن يستطيع الدخول بعدها، وبياناته تبقى محفوظة وتظهر لك.`
      );
      if (!ok) return;
    }
    setStatus.mutate({ rep, status: next });
  };

  const submitReset = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!resetFor) return;
    if (newPassword.length < 8) {
      setResetError('كلمة المرور لازم ٨ أحرف على الأقل');
      return;
    }
    setResetError(null);
    resetPassword.mutate({ rep: resetFor, password: newPassword });
  };

  const change = (field: keyof CreateValues, value: string): void => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    const parsed = createSchema.safeParse(values);
    if (!parsed.success) {
      const next: CreateErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof CreateValues;
        if (!next[field]) next[field] = issue.message;
      }
      setErrors(next);
      // Move focus to the first field that failed, so a keyboard or screen
      // reader user lands on the error instead of hunting for it.
      const order: Array<keyof CreateValues> = ['name', 'phone', 'username', 'password'];
      const first = order.find((field) => next[field]);
      if (first) document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    if (parsed.data.targetAmount !== '') {
      const target = Number(parsed.data.targetAmount);
      if (!Number.isFinite(target) || target <= 0) {
        setErrors({ targetAmount: 'المستهدف لازم يكون رقمًا أكبر من صفر' });
        return;
      }
    }
    create.mutate(parsed.data);
  };

  const openForm = (): void => {
    setCreated(null);
    setShowForm(true);
  };

  const rows = list.data?.reps ?? [];
  const repCount = counted(rows.length, 'مندوب واحد', 'مندوبان', 'مناديب', 'مندوبًا');
  const period = list.data ? `${list.data.month}/${list.data.year}` : '';

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">المناديب</h1>
          <p className="t-sub">
            إنشاء حساب مندوب وتسليمه بياناته، ومتابعة ما يعمل عليه. لا يستطيع المندوب إنشاء حساب
            لنفسه؛ الحسابات تُنشأ من هنا فقط.
          </p>
        </div>
        {!showForm && (
          <div className="t-actions">
            <button type="button" className="t-btn t-btn-primary" onClick={openForm}>
              <IconPlus />
              مندوب جديد
            </button>
          </div>
        )}
      </div>

      {created && (
        <div className="t-card" role="status">
          <div className="t-card-head">
            <h2 className="t-card-title">تم إنشاء حساب {created.name}</h2>
            <span className="t-card-meta">سلّم البيانات للمندوب بنفسك</span>
          </div>
          <div className="t-card-body">
            <div className="t-def">
              <div className="t-def-item">
                <span className="t-def-label">اسم الدخول</span>
                <span className="t-def-value" dir="ltr">
                  {created.username}
                </span>
              </div>
              <div className="t-def-item">
                <span className="t-def-label">كلمة المرور</span>
                <span className="t-def-value">كتبتها بنفسك، ولا تُعرض بعد الحفظ</span>
              </div>
            </div>
            <p className="t-hint" style={{ marginBlockStart: 'var(--space-3)' }}>
              الحساب نشط من أول لحظة، ويرى المندوب بياناته وحدها.
            </p>
          </div>
        </div>
      )}

      {showForm && (
        <form className="t-card t-reveal" onSubmit={submit} noValidate>
          <div className="t-card-head">
            <h2 className="t-card-title">مندوب جديد</h2>
            <span className="t-card-meta">الحالة نشط افتراضيًا</span>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {create.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(create.error)}
                </div>
              )}

              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="rep-name">
                    اسم المندوب
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="rep-name"
                    className={`t-input${errors.name ? ' t-input-invalid' : ''}`}
                    value={values.name}
                    onChange={(event) => change('name', event.target.value)}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? 'rep-name-error' : undefined}
                    autoFocus
                  />
                  {errors.name && (
                    <span className="t-field-error" id="rep-name-error">
                      {errors.name}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="rep-phone">
                    الجوال
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="rep-phone"
                    className={`t-input${errors.phone ? ' t-input-invalid' : ''}`}
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    placeholder="05xxxxxxxx"
                    value={values.phone}
                    onChange={(event) => change('phone', event.target.value)}
                    aria-invalid={Boolean(errors.phone)}
                    aria-describedby={errors.phone ? 'rep-phone-error' : undefined}
                  />
                  {errors.phone && (
                    <span className="t-field-error" id="rep-phone-error">
                      {errors.phone}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="rep-username">
                    اسم الدخول
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="rep-username"
                    className={`t-input${errors.username ? ' t-input-invalid' : ''}`}
                    dir="ltr"
                    autoComplete="off"
                    value={values.username}
                    onChange={(event) => change('username', event.target.value)}
                    aria-invalid={Boolean(errors.username)}
                    aria-describedby={errors.username ? 'rep-username-error' : 'rep-username-hint'}
                  />
                  {errors.username ? (
                    <span className="t-field-error" id="rep-username-error">
                      {errors.username}
                    </span>
                  ) : (
                    <span className="t-hint" id="rep-username-hint">
                      يستخدمه المندوب للدخول. الحروف الكبيرة والصغيرة واحد، فلا يتكرر مع مندوب
                      آخر — لو الاسم محجوز ضيف أرقام جنبه.
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="rep-password">
                    كلمة المرور
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="rep-password"
                    className={`t-input${errors.password ? ' t-input-invalid' : ''}`}
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    value={values.password}
                    onChange={(event) => change('password', event.target.value)}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'rep-password-error' : undefined}
                  />
                  {errors.password && (
                    <span className="t-field-error" id="rep-password-error">
                      {errors.password}
                    </span>
                  )}
                  <label className="t-check">
                    <input
                      type="checkbox"
                      checked={showPassword}
                      onChange={(event) => setShowPassword(event.target.checked)}
                    />
                    إظهار كلمة المرور
                  </label>
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="rep-city">
                    المدينة
                  </label>
                  <input
                    id="rep-city"
                    className="t-input"
                    value={values.city}
                    onChange={(event) => change('city', event.target.value)}
                  />
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="rep-target">
                    مستهدف الشهر
                  </label>
                  <input
                    id="rep-target"
                    className={`t-input${errors.targetAmount ? ' t-input-invalid' : ''}`}
                    inputMode="numeric"
                    dir="ltr"
                    placeholder="600000"
                    value={values.targetAmount}
                    onChange={(event) => change('targetAmount', event.target.value)}
                    aria-invalid={Boolean(errors.targetAmount)}
                    aria-describedby={errors.targetAmount ? 'rep-target-error' : 'rep-target-hint'}
                  />
                  {errors.targetAmount ? (
                    <span className="t-field-error" id="rep-target-error">
                      {errors.targetAmount}
                    </span>
                  ) : (
                    <span className="t-hint" id="rep-target-hint">
                      بالريال عن الشهر الحالي. يمكن تعديله لاحقًا.
                    </span>
                  )}
                </div>

                <div className="t-field t-field-wide">
                  <label className="t-label" htmlFor="rep-districts">
                    الأحياء المسندة
                  </label>
                  <input
                    id="rep-districts"
                    className="t-input"
                    placeholder="العليا، الملز، النرجس"
                    value={values.districts}
                    onChange={(event) => change('districts', event.target.value)}
                    aria-describedby="rep-districts-hint"
                  />
                  <span className="t-hint" id="rep-districts-hint">
                    مفصولة بفاصلة. تُسجَّل أحياء باسم المندوب بتاريخ استهداف اليوم، ويمكنه تعديلها
                    من شاشة التخطيط.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={() => setShowForm(false)}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={create.isPending}>
              {create.isPending ? 'جارٍ الإنشاء…' : 'إنشاء الحساب'}
            </button>
          </div>
        </form>
      )}

      {resetFor && (
        <form className="t-card t-reveal" onSubmit={submitReset} noValidate>
          <div className="t-card-head">
            <h2 className="t-card-title">كلمة مرور جديدة — {resetFor.name}</h2>
            <span className="t-card-meta">تُسلَّم للمندوب بنفسك</span>
          </div>
          <div className="t-card-body">
            <div className="t-stack">
              {resetError && (
                <div className="t-alert" role="alert">
                  {resetError}
                </div>
              )}
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="rep-new-password">
                    كلمة المرور الجديدة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="rep-new-password"
                    className="t-input"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoFocus
                  />
                  <label className="t-check">
                    <input
                      type="checkbox"
                      checked={showPassword}
                      onChange={(event) => setShowPassword(event.target.checked)}
                    />
                    إظهار كلمة المرور
                  </label>
                </div>
              </div>
            </div>
          </div>
          <div className="t-card-foot">
            <button
              type="button"
              className="t-btn t-btn-ghost"
              onClick={() => {
                setResetFor(null);
                setNewPassword('');
                setResetError(null);
              }}
            >
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={resetPassword.isPending}>
              {resetPassword.isPending ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}
            </button>
          </div>
        </form>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة المناديب</h2>
          <span className="t-card-meta">
            {repCount}
            {period ? ` · ${period}` : ''}
          </span>
        </div>

        {list.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(list.error)}
            </div>
          </div>
        )}

        {rowError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {rowError}
            </div>
          </div>
        )}

        {list.isLoading ? (
          <div className="t-table-wrap">
            <table className="t-table">
              <tbody>
                {[0, 1, 2].map((row) => (
                  <tr key={row}>
                    {[0, 1, 2, 3, 4].map((cell) => (
                      <td key={cell}>
                        <span
                          className={`t-skeleton ${cell > 2 ? 't-skeleton-cell-sm' : 't-skeleton-cell'}`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">لا يوجد مناديب بعد</div>
            <div>أنشئ أول حساب مندوب، وسلّمه اسم الدخول وكلمة المرور.</div>
            <div className="t-empty-action">
              <button type="button" className="t-btn" onClick={openForm}>
                <IconPlus />
                مندوب جديد
              </button>
            </div>
          </div>
        ) : (
          <div className="t-table-wrap">
            <table className="t-table t-table-labelled">
              <thead>
                <tr>
                  <th scope="col">المندوب</th>
                  <th scope="col">الجوال</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">الأحياء والفرص</th>
                  <th scope="col">العروض</th>
                  <th scope="col">المعتمد</th>
                  <th scope="col">مستهدف الشهر</th>
                  <th scope="col">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((rep) => (
                  <tr key={rep.id}>
                    <td className="t-cell-name" data-label="المندوب">
                      <div>
                        {rep.name}
                        <div className="t-hint" dir="ltr">
                          {rep.username}
                        </div>
                      </div>
                    </td>
                    <td className="t-cell-muted t-cell-nowrap" data-label="الجوال" dir="ltr">
                      {rep.phone}
                    </td>
                    <td className="t-cell-status" data-label="الحالة">
                      <StatusPill status={rep.status} />
                    </td>
                    <td className="t-cell-muted" data-label="الأحياء والفرص">
                      {countText(rep)}
                    </td>
                    <td className="t-cell-amount" data-label="العروض">
                      {counted(rep.offers, 'عرض واحد', 'عرضان', 'عروض', 'عرضًا')}
                    </td>
                    <td className="t-cell-amount" data-label="المعتمد">
                      <div>{formatMoney(rep.approvedTotal)}</div>
                      <div className="t-hint">محصّل {formatMoney(rep.collectedTotal)}</div>
                    </td>
                    <td className="t-cell-amount" data-label="مستهدف الشهر">
                      {rep.targetAmount === null ? (
                        <span className="t-cell-muted">لا يوجد مستهدف</span>
                      ) : (
                        <div>
                          {formatMoney(rep.targetAmount)}
                          <div className="t-hint">
                            {rep.achievement === null ? '—' : `${rep.achievement}%`} · منجز{' '}
                            {formatMoney(rep.achievedThisMonth)}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="t-cell-actions">
                      <div className="t-row-actions">
                        <Link className="t-btn t-btn-sm" to={`/admin/reps/${rep.id}`}>
                          فتح
                        </Link>
                        <button
                          type="button"
                          className={`t-btn t-btn-sm${rep.status === 'active' ? ' t-btn-danger' : ''}`}
                          onClick={() => toggleStatus(rep)}
                          disabled={setStatus.isPending && setStatus.variables?.rep.id === rep.id}
                          aria-label={`${rep.status === 'active' ? 'إيقاف' : 'تفعيل'} حساب ${rep.name}`}
                        >
                          {rep.status === 'active' ? 'إيقاف' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          className="t-btn t-btn-ghost t-btn-sm"
                          onClick={() => {
                            setResetFor(rep);
                            setNewPassword('');
                            setResetError(null);
                          }}
                          aria-label={`كلمة مرور جديدة لـ ${rep.name}`}
                        >
                          كلمة المرور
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

      <p className="t-hint">
        آخر تحديث للقائمة {formatDate(new Date())} — الأرقام تُقرأ من الفرص والعروض والدفعات مباشرة.
      </p>
    </div>
  );
}
