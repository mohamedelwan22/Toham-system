import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, errorMessage, type OfferStatus, type OpportunityStatus } from '../lib/api';
import { formatMoney } from '../lib/format';
import DateField from '../components/DateField';
import Rule72Chip from '../components/Rule72Chip';
import MandatoryChip from '../components/MandatoryChip';
import FilterBar, { type ActiveFilter } from '../components/FilterBar';
import CustomerHistoryModal from '../components/CustomerHistoryModal';
import '../styles/toham.css';
import { todayLocal } from '../lib/today';
import { PHONE_INVALID_MESSAGE, normalizeSaudiPhone, validateSaudiPhone } from '../lib/zodSchema';

type OfferRow = {
  id: string;
  offerNo: string;
  leadId: string;
  amount: string;
  offerDate: string;
  sentAt: string | null;
  status: OfferStatus;
  hidden: boolean;
  // بادج «رفض قبل كده»: الخادم بيحسبه من رقم جوال العميل.
  customerRejectedBefore?: boolean;
  lastActionAt: string | null;
  closedAt: string | null;
  createdAt: string;
  lead: {
    id: string;
    clientName: string;
    phone: string;
    districtId: string;
    repId: string;
    opportunity?: { id: string; name: string; status: OpportunityStatus } | null;
  };
  followups: Array<{ id: string; seq: number; date: string; createdAt: string }>;
  approval: { approvedAmount: string; installmentsCount: number } | null;
  // توقيت الخادم ومهلة الـ72 ساعة، حتى يحسب العدّاد من مصدر واحد.
  serverNow?: string;
  deadlineAt?: string | null;
  remainingSeconds?: number | null;
  ruleHours?: number;
  mandatoryRemaining?: number;
};

type OpportunityRow = {
  id: string;
  name: string;
  status: OpportunityStatus;
  districtId: string;
  leadId: string | null;
  lead: { id: string; clientName: string } | null;
  district: { name: string } | null;
};

type OpportunityPage = {
  rows: OpportunityRow[];
  total: number;
  page: number;
  pages: number;
};

type District = { id: string; name: string };

type OpportunityDetail = {
  id: string;
  name: string;
  status: OpportunityStatus;
  district: { name: string } | null;
  lead: { id: string; clientName: string } | null;
};

const STATUS_LABELS: Record<OfferStatus, string> = {
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

// «عروض السعر» ما بقتش تعرض المعتمد (مكانه «المشاريع المعتمدة»)، والمرفوض
// خرج منها نهائيًا بقرار المستخدم، فالفلتر ما يعرضش حالة مالهاش صفوف هنا.
const STATUS_ORDER: OfferStatus[] = ['draft', 'sent', 'followup_1', 'followup_2', 'followup_3'];

// Tints come from the design system: .t-badge-done (green), .t-badge-upcoming
// (amber) and .t-badge-late (red). Draft has no tint of its own, so it stays
// neutral. The Arabic label always carries the status, never the colour.
const STATUS_TONE: Record<OfferStatus, string> = {
  draft: 't-badge',
  sent: 't-badge t-badge-upcoming',
  followup_1: 't-badge t-badge-upcoming',
  followup_2: 't-badge t-badge-upcoming',
  followup_3: 't-badge t-badge-upcoming',
  approved: 't-badge t-badge-done',
  rejected: 't-badge t-badge-late',
};

function OfferStatusBadge({ status }: { status: OfferStatus }) {
  const neutral =
    status === 'draft'
      ? {
          background: 'var(--surface-muted)',
          borderColor: 'var(--border)',
          color: 'var(--text-muted)',
        }
      : undefined;
  return (
    <span className={STATUS_TONE[status]} style={neutral}>
      {STATUS_LABELS[status]}
    </span>
  );
}

// Dates are shown Gregorian, Latin digits, dd/MM/yyyy, matching the date inputs.
const formatDate = (value: string | Date | null | undefined) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
};

const money = formatMoney;

const offerCount = (n: number) =>
  n === 0 ? 'لا عروض' : n === 1 ? 'عرض واحد' : n === 2 ? 'عرضان' : `${n} عروض`;

// Rule 5.1: the 72-hour clock runs from the last recorded action, not from the
// send date alone. Follow-ups count as actions.
function lastActionOf(offer: OfferRow): Date | null {
  const stamps: Array<string | null> = [
    offer.lastActionAt,
    offer.sentAt,
    ...offer.followups.map((f) => f.createdAt),
  ];
  let latest: Date | null = null;
  for (const stamp of stamps) {
    if (!stamp) continue;
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) continue;
    if (!latest || date > latest) latest = date;
  }
  return latest;
}

// GET /api/offers carries the lead but not the opportunity it came from, and
// اختيار العميل بيعتمد على بحث على السيرفر: طلب واحد بدل خمس صفحات، ومندوب
// عنده أكتر من ١٠٠ فرصة لسه بيلاقي عميله القديم.
async function fetchOpportunities(search: string): Promise<OpportunityRow[]> {
  const res = await api.get('/opportunities', {
    params: { status: 'lead', page: 1, ...(search.trim() ? { q: search.trim() } : {}) },
  });
  return (res.data.data as OpportunityPage).rows;
}

const createSchema = z.object({
  leadId: z.string().min(1, 'اختر العميل'),
  amount: z
    .string()
    .min(1, 'قيمة العرض مطلوبة')
    .refine(
      (value) => Number.isFinite(Number(value)) && Number(value) > 0,
      'قيمة العرض يجب أن تكون رقمية أكبر من صفر'
    ),
  offerDate: z.string().min(1, 'تاريخ العرض مطلوب'),
});

type CreateValues = z.infer<typeof createSchema>;
type CreateErrors = Partial<Record<keyof CreateValues, string>>;

const today = () => todayLocal();

const emptyCreate = (): CreateValues => ({ leadId: '', amount: '', offerDate: today() });

/**
 * عرض سعر مباشر: نفس بيانات الطريق العادي (فرصة ← عميل محتمل ← عرض) في فورم
 * واحد. القواعد هنا هي نفس قواعد شاشة الفرصة وشاشة العرض بالحرف، والحفظ
 * بيمشي على نفس المسارات: /opportunities ثم /convert ثم /offers ثم /send.
 */
const directSchema = z.object({
  name: z.string().trim().min(1, 'اسم الفرصة مطلوب'),
  districtName: z.string().trim().min(1, 'اكتب اسم الحي'),
  visitDate: z.string().min(1, 'تاريخ الزيارة مطلوب'),
  result: z.string().trim().min(1, 'نتيجة الزيارة مطلوبة'),
  clientName: z.string().trim().min(1, 'اسم العميل مطلوب'),
  phone: z
    .string()
    .trim()
    .min(1, 'جوال العميل مطلوب')
    .refine((value) => validateSaudiPhone(value) !== null, PHONE_INVALID_MESSAGE),
  amount: z
    .string()
    .min(1, 'قيمة العرض مطلوبة')
    .refine(
      (value) => Number.isFinite(Number(value)) && Number(value) > 0,
      'قيمة العرض يجب أن تكون رقمية أكبر من صفر'
    ),
  offerDate: z.string().min(1, 'تاريخ العرض مطلوب'),
});

type DirectValues = z.infer<typeof directSchema>;
type DirectErrors = Partial<Record<keyof DirectValues, string>>;

const emptyDirect = (visitDate: string): DirectValues => ({
  name: '',
  districtName: '',
  visitDate,
  result: '',
  clientName: '',
  phone: '',
  amount: '',
  offerDate: today(),
});

const IconDirect = (): JSX.Element => (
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
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
  </svg>
);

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
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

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

const IconEye = () => (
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
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconTrash = () => (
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
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
  </svg>
);

function downloadCsv(rows: OfferRow[], opportunityByLead: Map<string, OpportunityRow>) {
  const header = [
    'رقم العرض',
    'العميل',
    'الجوال',
    'الفرصة',
    'الحي',
    'المبلغ',
    'الحالة',
    'تاريخ العرض',
    'آخر متابعة',
  ];
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = rows.map((offer) =>
    [
      offer.offerNo,
      offer.lead.clientName,
      offer.lead.phone,
      offer.lead.opportunity?.name ?? opportunityByLead.get(offer.leadId)?.name ?? '',
      opportunityByLead.get(offer.leadId)?.district?.name ?? '',
      money(offer.amount),
      STATUS_LABELS[offer.status],
      formatDate(offer.offerDate),
      formatDate(lastActionOf(offer)),
    ]
      .map((value) => cell(String(value)))
      .join(',')
  );
  const csv = `\uFEFF${header.map(cell).join(',')}\r\n${lines.join('\r\n')}\r\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `العروض-${today()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function OffersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const status = searchParams.get('status') ?? 'all';
  const districtId = searchParams.get('districtId') ?? '';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const q = searchParams.get('q') ?? '';
  const opportunityId = searchParams.get('opportunityId') ?? '';

  const [creating, setCreating] = useState(false);
  const [values, setValues] = useState<CreateValues>(emptyCreate);
  const [errors, setErrors] = useState<CreateErrors>({});
  // عرض سعر مباشر: فورم واحد بيكتب فيه المندوب بيانات الفرصة والعميل والعرض.
  const [direct, setDirect] = useState(false);
  const [directValues, setDirectValues] = useState<DirectValues>(() => emptyDirect(today()));
  const [directErrors, setDirectErrors] = useState<DirectErrors>({});
  // اللي اتسجل فعلًا في المحاولة الجارية، فإعادة المحاولة بعد خطأ في خطوة
  // ما بتعملش سجل تاني من الأول.
  const directProgress = useRef<{ opportunityId?: string; leadId?: string; offerId?: string }>({});
  // زر واحد فوق القائمة يبدّل بين العروض الظاهرة والمخفية، نفس اللي في الفرص.
  const [showHidden, setShowHidden] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  // مودال تاريخ العميل: بيتفتح من زرار «الهيستوري» جنب اسم العميل.
  const [historyFor, setHistoryFor] = useState<{ phone: string; name: string } | null>(null);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  // FR-23: the period, the district and the status are filtered by the API, so
  // what the list shows is what the server holds for that filter, not whatever
  // happened to be loaded. The client-side pass below stays as a guard and adds
  // the free-text search, which the API does not do.
  const offers = useQuery({
    queryKey: ['offers', status, districtId, from, to, showHidden],
    queryFn: async () =>
      (
        await api.get('/offers', {
          params: { status, districtId, from, to, ...(showHidden ? { hidden: 'true' } : {}) },
        })
      ).data.data as OfferRow[],
  });

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () => (await api.get('/districts')).data.data as District[],
  });

  const [leadSearch, setLeadSearch] = useState('');
  const [leadSearchDebounced, setLeadSearchDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setLeadSearchDebounced(leadSearch), 300);
    return () => clearTimeout(timer);
  }, [leadSearch]);

  const opportunities = useQuery({
    queryKey: ['opportunities', 'offer-links', leadSearchDebounced],
    queryFn: () => fetchOpportunities(leadSearchDebounced),
  });

  const preselected = useQuery({
    queryKey: ['opportunity', opportunityId],
    queryFn: async () =>
      (await api.get(`/opportunities/${opportunityId}`)).data.data as OpportunityDetail,
    enabled: Boolean(opportunityId),
  });

  // Opening the form from an opportunity pre-selects its client, so the name
  // and the opportunity never have to be retyped.
  useEffect(() => {
    const preselectedLead = preselected.data?.lead;
    if (!preselectedLead || preselected.data?.status !== 'lead') return;
    setValues((current) => (current.leadId ? current : { ...current, leadId: preselectedLead.id }));
  }, [preselected.data]);

  const leadOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ id: string; label: string }> = [];
    for (const row of opportunities.data ?? []) {
      if (!row.lead || seen.has(row.lead.id)) continue;
      seen.add(row.lead.id);
      options.push({
        id: row.lead.id,
        label: `${row.lead.clientName} — ${row.name}${
          row.district ? ` · ${row.district.name}` : ''
        }`,
      });
    }
    const pre = preselected.data?.lead;
    if (pre && preselected.data?.status === 'lead' && !seen.has(pre.id)) {
      options.unshift({
        id: pre.id,
        label: `${pre.clientName} — ${preselected.data?.name ?? ''}`,
      });
    }
    return options;
  }, [opportunities.data, preselected.data]);

  const opportunityByLead = useMemo(() => {
    const map = new Map<string, OpportunityRow>();
    for (const row of opportunities.data ?? []) {
      if (row.lead) map.set(row.lead.id, row);
    }
    return map;
  }, [opportunities.data]);

  const districtName = (id: string) =>
    districts.data?.find((district) => district.id === id)?.name ?? '—';

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (offers.data ?? []).filter((offer) => {
      if (status !== 'all' && offer.status !== status) return false;
      if (districtId && offer.lead.districtId !== districtId) return false;
      if (from && offer.offerDate.slice(0, 10) < from) return false;
      if (to && offer.offerDate.slice(0, 10) > to) return false;
      if (needle) {
        const opportunity = opportunityByLead.get(offer.leadId);
        const haystack = [
          offer.lead.clientName,
          offer.lead.phone,
          offer.offerNo,
          offer.lead.opportunity?.name ?? opportunity?.name ?? '',
          districtName(offer.lead.districtId),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
    // districtName reads from the districts query, so it is listed below.
  }, [offers.data, status, districtId, from, to, q, opportunityByLead, districts.data]);

  const create = useMutation({
    mutationFn: async (input: CreateValues) =>
      api.post('/offers', {
        leadId: input.leadId,
        amount: input.amount,
        offerDate: input.offerDate,
      }),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      const created = response.data.data as { id: string };
      setValues(emptyCreate());
      setErrors({});
      setCreating(false);
      const next = new URLSearchParams(searchParams);
      next.delete('opportunityId');
      setSearchParams(next, { replace: true });
      navigate(`/offers/${created.id}`);
    },
  });

  const formOpen = creating || Boolean(opportunityId);

  // تاريخ الزيارة في الفورم المباشر هو تاريخ التسجيل من الخادم، زي شاشة الفرص.
  const directRegistration = useQuery({
    queryKey: ['registration-date'],
    queryFn: async () =>
      (await api.get('/opportunities/registration-date')).data.data as {
        date: string;
        timezone: string;
      },
    staleTime: 0,
  });

  useEffect(() => {
    if (!direct) return;
    const day = directRegistration.data?.date;
    if (!day) return;
    setDirectValues((current) =>
      current.visitDate ? current : { ...current, visitDate: day }
    );
  }, [direct, directRegistration.data]);

  /**
   * عرض سعر مباشر: الفرصة والعميل والعرض في خطوة واحدة، على نفس المسارات
   * الموجودة بالترتيب، فالسجلات بتطلع زي الطريق العادي بالظبط (فرصة مرتبطة
   * بحي، عميل محتمل، عرض بحالة «تم الإرسال») وما بيتعملش أي منطق موازي.
   *
   * لو خطوة وقعت، اللي اتسجل قبلها محفوظ في directProgress، فالضغط على الحفظ
   * تاني بيكمل من مكانه بدل ما يعمل فرصة أو عرض مكرر.
   */
  const directSend = useMutation({
    mutationFn: async (input: DirectValues) => {
      const progress = directProgress.current;

      if (!progress.opportunityId) {
        const created = await api.post('/opportunities', {
          name: input.name.trim(),
          districtName: input.districtName.trim(),
          visitDate: input.visitDate,
          result: input.result.trim(),
        });
        progress.opportunityId = (created.data.data as { id: string }).id;
      }

      if (!progress.leadId) {
        try {
          const converted = await api.post(`/opportunities/${progress.opportunityId}/convert`, {
            clientName: input.clientName.trim(),
            phone: normalizeSaudiPhone(input.phone),
          });
          progress.leadId = (converted.data.data as { id: string }).id;
        } catch (err) {
          // الفرصة اللي اتسجلت في نفس اللحظة بتتشال، عشان ما تفضلش فرصة يتيمة
          // في القائمة، والمحاولة الجاية تبدأ نضيفة.
          await api.delete(`/opportunities/${progress.opportunityId}`).catch(() => undefined);
          progress.opportunityId = undefined;
          throw err;
        }
      }

      if (!progress.offerId) {
        const offer = await api.post('/offers', {
          leadId: progress.leadId,
          amount: input.amount,
          offerDate: input.offerDate,
        });
        progress.offerId = (offer.data.data as { id: string }).id;
      }

      // العرض اتبعت أصلًا، فحالته بتبقى «تم الإرسال» على طول.
      await api.post(`/offers/${progress.offerId}/send`);
      return { id: progress.offerId };
    },
    onSuccess: ({ id }) => {
      directProgress.current = {};
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['districts'] });
      setDirect(false);
      setDirectValues(emptyDirect(directRegistration.data?.date ?? today()));
      setDirectErrors({});
      navigate(`/offers/${id}`);
    },
    onError: () => {
      // اللي اتسجل فعلًا قبل الخطوة اللي وقعت يظهر في قوايمه على طول.
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['districts'] });
    },
  });
  const hasFilters = Boolean(status !== 'all' || districtId || from || to || q);

  const hide = useMutation({
    mutationFn: async (id: string) => api.patch(`/offers/${id}/hide`),
    onSuccess: () => {
      setRowError(null);
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setRowError(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/offers/${id}`),
    onSuccess: () => {
      setRowError(null);
      queryClient.invalidateQueries({ queryKey: ['offers'] });
      queryClient.invalidateQueries({ queryKey: ['opportunities'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setRowError(errorMessage(err)),
  });

  const handleHide = (offer: OfferRow) => {
    setRowError(null);
    hide.mutate(offer.id);
  };

  const handleDelete = (offer: OfferRow) => {
    const lines = [`حذف العرض ${offer.offerNo}؟ لا يمكن التراجع عن الحذف.`];
    if (offer.status === 'approved') {
      lines.push('العرض معتمد، فسجل التعميد يتحذف معه.');
    }
    lines.push('إذا لم يتبقَّ للعميل عرض آخر، تعود الفرصة إلى قائمة الفرص.');
    if (!window.confirm(lines.join(' '))) return;
    setRowError(null);
    remove.mutate(offer.id);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const name = event.target.name as keyof CreateValues;
    setValues({ ...values, [name]: event.target.value });
    setErrors({ ...errors, [name]: undefined });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = createSchema.safeParse(values);
    if (!parsed.success) {
      const next: CreateErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof CreateValues;
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  };

  const closeForm = () => {
    setCreating(false);
    setErrors({});
    setValues(emptyCreate());
    if (opportunityId) setParam('opportunityId', '');
  };

  const openDirect = (): void => {
    setCreating(false);
    setErrors({});
    directSend.reset();
    directProgress.current = {};
    setDirectErrors({});
    setDirectValues(emptyDirect(directRegistration.data?.date ?? today()));
    setDirect(true);
  };

  const closeDirect = (): void => {
    setDirect(false);
    setDirectErrors({});
    setDirectValues(emptyDirect(today()));
    directProgress.current = {};
    directSend.reset();
  };

  const handleDirectChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const name = event.target.name as keyof DirectValues;
    setDirectValues({ ...directValues, [name]: event.target.value });
    setDirectErrors({ ...directErrors, [name]: undefined });
  };

  const handleDirectSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = directSchema.safeParse(directValues);
    if (!parsed.success) {
      const next: DirectErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof DirectValues;
        if (!next[key]) next[key] = issue.message;
      }
      setDirectErrors(next);
      return;
    }
    setDirectErrors({});
    directSend.mutate(parsed.data);
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (opportunityId) next.set('opportunityId', opportunityId);
    setSearchParams(next, { replace: true });
  };

  // كل فلتر نشط يظهر كشريحة تحته، فالمستخدم يشوف اللي مفلتر عليه ويلغيه بضغطة.
  const activeFilters: ActiveFilter[] = [];
  if (q) activeFilters.push({ key: 'q', label: `بحث: ${q}`, onClear: () => setParam('q', '') });
  if (status !== 'all')
    activeFilters.push({
      key: 'status',
      label: `الحالة: ${STATUS_LABELS[status as OfferStatus] ?? status}`,
      onClear: () => setParam('status', 'all'),
    });
  if (districtId)
    activeFilters.push({
      key: 'districtId',
      label: `الحي: ${districtName(districtId)}`,
      onClear: () => setParam('districtId', ''),
    });
  if (from) activeFilters.push({ key: 'from', label: `من: ${formatDate(from)}`, onClear: () => setParam('from', '') });
  if (to) activeFilters.push({ key: 'to', label: `إلى: ${formatDate(to)}`, onClear: () => setParam('to', '') });

  return (
    <div className="t-page">
      <div className="t-header">
        <div className="t-header-text">
          <h1 className="t-title">عروض السعر</h1>
          <p className="t-sub">
            كل عرض سعّرته لعميل محتمل، بحالته وآخر متابعة عليه. العرض يبدأ مسودة، ثم يُعلَّم مرسلًا فيبدأ
            عدّاد الـ72 ساعة، وينتهي بتعميد أو رفض مكتوب.
          </p>
        </div>
        <div className="t-actions">
          <button
            type="button"
            className="t-btn t-btn-ghost"
            onClick={() => downloadCsv(rows, opportunityByLead)}
            disabled={rows.length === 0}
          >
            <IconExport />
            تصدير Excel (CSV)
          </button>
          {!formOpen && !direct && (
            <>
              <button type="button" className="t-btn t-btn-ghost" onClick={openDirect}>
                <IconDirect />
                عرض سعر مباشر
              </button>
              <button type="button" className="t-btn t-btn-primary" onClick={() => setCreating(true)}>
                <IconPlus />
                إنشاء عرض
              </button>
            </>
          )}
        </div>
      </div>

      {formOpen && (
        <form className="t-card t-reveal" onSubmit={handleSubmit} noValidate>
          <div className="t-card-head">
            <h2 className="t-card-title">عرض سعر جديد</h2>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {opportunityId && preselected.data && (preselected.data.status !== 'lead' || !preselected.data.lead) && (
                <div className="t-alert" role="alert">
                  هذه الفرصة لم تُحوَّل بعد إلى عميل محتمل. حوّلها أولًا من شاشة الفرص ثم أنشئ عرضها.
                </div>
              )}

              {create.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(create.error)}
                </div>
              )}

              {opportunityId && preselected.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(preselected.error)}
                </div>
              )}

              <div className="t-field t-field-wide">
                <label className="t-label" htmlFor="offer-lead-search">
                  ابحث عن العميل
                </label>
                <input
                  id="offer-lead-search"
                  className="t-input"
                  value={leadSearch}
                  onChange={(event) => setLeadSearch(event.target.value)}
                  placeholder="اسم العميل أو الفرصة أو الجوال"
                />
              </div>

              <div className="t-form-grid">
                <div className="t-field t-field-wide">
                  <label className="t-label" htmlFor="offer-lead">
                    العميل
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <select
                    id="offer-lead"
                    className={`t-input${errors.leadId ? ' t-input-invalid' : ''}`}
                    name="leadId"
                    value={values.leadId}
                    onChange={handleChange}
                    aria-invalid={Boolean(errors.leadId)}
                    aria-describedby={errors.leadId ? 'offer-lead-error' : undefined}
                  >
                    <option value="">اختر العميل</option>
                    {leadOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {opportunities.isLoading && <span className="t-hint">جارٍ تحميل العملاء…</span>}
                  {errors.leadId && (
                    <span className="t-field-error" id="offer-lead-error">
                      {errors.leadId}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="offer-amount">
                    قيمة العرض (ر.س)
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="offer-amount"
                    className={`t-input${errors.amount ? ' t-input-invalid' : ''}`}
                    name="amount"
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    placeholder="0.00"
                    value={values.amount}
                    onChange={handleChange}
                    aria-invalid={Boolean(errors.amount)}
                    aria-describedby={errors.amount ? 'offer-amount-error' : undefined}
                  />
                  {errors.amount && (
                    <span className="t-field-error" id="offer-amount-error">
                      {errors.amount}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="offer-date">
                    تاريخ العرض
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <DateField
                    id="offer-date"
                    className={`t-input${errors.offerDate ? ' t-input-invalid' : ''}`}
                    name="offerDate"
                    dir="ltr"
                    value={values.offerDate}
                    onChange={handleChange}
                    aria-invalid={Boolean(errors.offerDate)}
                    aria-describedby={errors.offerDate ? 'offer-date-error' : undefined}
                  />
                  {errors.offerDate && (
                    <span className="t-field-error" id="offer-date-error">
                      {errors.offerDate}
                    </span>
                  )}
                </div>
              </div>

              <p className="t-hint">
                رقم العرض يُنشأ تلقائيًا بصيغة OF-YYYY-NNNN. العرض يُكتب ويُرسل من واتساب بيد المندوب،
                والنظام يسجّل القيمة والتاريخ فقط.
              </p>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={closeForm}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={create.isPending}>
              {create.isPending ? 'جارٍ الحفظ…' : 'حفظ العرض'}
            </button>
          </div>
        </form>
      )}

      {direct && (
        <form
          className="t-card t-reveal"
          onSubmit={handleDirectSubmit}
          noValidate
          aria-label="عرض سعر مباشر"
        >
          <div className="t-card-head">
            <h2 className="t-card-title">عرض سعر مباشر</h2>
            <span className="t-card-meta">فرصة وعميل وعرض في خطوة واحدة</span>
          </div>

          <div className="t-card-body">
            <div className="t-stack">
              {directSend.isError && (
                <div className="t-alert" role="alert">
                  {errorMessage(directSend.error)}
                </div>
              )}

              <p className="t-hint">بيانات الفرصة</p>
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="direct-name">
                    اسم الفرصة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-name"
                    className={`t-input${directErrors.name ? ' t-input-invalid' : ''}`}
                    name="name"
                    value={directValues.name}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.name)}
                    aria-describedby={directErrors.name ? 'direct-name-error' : undefined}
                  />
                  {directErrors.name && (
                    <span className="t-field-error" id="direct-name-error">
                      {directErrors.name}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="direct-district">
                    الحي
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-district"
                    className={`t-input${directErrors.districtName ? ' t-input-invalid' : ''}`}
                    name="districtName"
                    value={directValues.districtName}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.districtName)}
                    aria-describedby={
                      directErrors.districtName ? 'direct-district-error' : undefined
                    }
                  />
                  {directErrors.districtName && (
                    <span className="t-field-error" id="direct-district-error">
                      {directErrors.districtName}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="direct-visit">
                    تاريخ الزيارة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <DateField
                    id="direct-visit"
                    className={`t-input${directErrors.visitDate ? ' t-input-invalid' : ''}`}
                    name="visitDate"
                    dir="ltr"
                    min={directRegistration.data?.date}
                    max={directRegistration.data?.date}
                    value={directValues.visitDate}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.visitDate)}
                    aria-describedby={directErrors.visitDate ? 'direct-visit-error' : undefined}
                  />
                  {directErrors.visitDate && (
                    <span className="t-field-error" id="direct-visit-error">
                      {directErrors.visitDate}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="direct-result">
                    نتيجة الزيارة
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-result"
                    className={`t-input${directErrors.result ? ' t-input-invalid' : ''}`}
                    name="result"
                    value={directValues.result}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.result)}
                    aria-describedby={directErrors.result ? 'direct-result-error' : undefined}
                  />
                  {directErrors.result && (
                    <span className="t-field-error" id="direct-result-error">
                      {directErrors.result}
                    </span>
                  )}
                </div>
              </div>

              <p className="t-hint">بيانات العميل المحتمل</p>
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="direct-client">
                    اسم العميل
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-client"
                    className={`t-input${directErrors.clientName ? ' t-input-invalid' : ''}`}
                    name="clientName"
                    value={directValues.clientName}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.clientName)}
                    aria-describedby={directErrors.clientName ? 'direct-client-error' : undefined}
                  />
                  {directErrors.clientName && (
                    <span className="t-field-error" id="direct-client-error">
                      {directErrors.clientName}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="direct-phone">
                    جوال العميل
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-phone"
                    className={`t-input${directErrors.phone ? ' t-input-invalid' : ''}`}
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    value={directValues.phone}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.phone)}
                    aria-describedby={directErrors.phone ? 'direct-phone-error' : undefined}
                  />
                  {directErrors.phone && (
                    <span className="t-field-error" id="direct-phone-error">
                      {directErrors.phone}
                    </span>
                  )}
                </div>
              </div>

              <p className="t-hint">بيانات العرض</p>
              <div className="t-form-grid">
                <div className="t-field">
                  <label className="t-label" htmlFor="direct-amount">
                    قيمة العرض (ر.س)
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="direct-amount"
                    className={`t-input${directErrors.amount ? ' t-input-invalid' : ''}`}
                    name="amount"
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    placeholder="0.00"
                    value={directValues.amount}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.amount)}
                    aria-describedby={directErrors.amount ? 'direct-amount-error' : undefined}
                  />
                  {directErrors.amount && (
                    <span className="t-field-error" id="direct-amount-error">
                      {directErrors.amount}
                    </span>
                  )}
                </div>

                <div className="t-field">
                  <label className="t-label" htmlFor="direct-offer-date">
                    تاريخ العرض
                    <span className="t-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <DateField
                    id="direct-offer-date"
                    className={`t-input${directErrors.offerDate ? ' t-input-invalid' : ''}`}
                    name="offerDate"
                    dir="ltr"
                    value={directValues.offerDate}
                    onChange={handleDirectChange}
                    aria-invalid={Boolean(directErrors.offerDate)}
                    aria-describedby={directErrors.offerDate ? 'direct-offer-date-error' : undefined}
                  />
                  {directErrors.offerDate && (
                    <span className="t-field-error" id="direct-offer-date-error">
                      {directErrors.offerDate}
                    </span>
                  )}
                </div>
              </div>

              <p className="t-hint">
                تُسجَّل فرصة في حي المندوب كما في شاشة الفرص، وتُحوَّل إلى عميل محتمل، ويُنشأ العرض
                ويُعلَّم «تم الإرسال» مباشرةً، فيظهر في قائمة العروض جاهزًا للمتابعة.
              </p>
            </div>
          </div>

          <div className="t-card-foot">
            <button type="button" className="t-btn t-btn-ghost" onClick={closeDirect}>
              <IconX />
              إلغاء
            </button>
            <button type="submit" className="t-btn t-btn-primary" disabled={directSend.isPending}>
              {directSend.isPending ? 'جارٍ الحفظ…' : 'حفظ وإرسال العرض'}
            </button>
          </div>
        </form>
      )}

      <div className="t-card">
        <div className="t-card-head">
          <h2 className="t-card-title">قائمة العروض</h2>
          <div className="t-actions">
            <span className="t-card-meta">{offerCount(rows.length)}</span>
            <button
              type="button"
              className="t-btn t-btn-sm"
              aria-pressed={showHidden}
              onClick={() => setShowHidden((value) => !value)}
            >
              <IconEye />
              {showHidden ? 'العروض الظاهرة' : 'العروض المخفية'}
            </button>
          </div>
        </div>

        <div className="t-card-body">
          <FilterBar active={activeFilters} onClearAll={hasFilters ? clearFilters : undefined}>
            <div className="t-field">
              <label className="t-label" htmlFor="offer-search">
                بحث
              </label>
              <input
                id="offer-search"
                className="t-input"
                type="search"
                placeholder="اسم العميل أو رقم العرض"
                value={q}
                onChange={(event) => setParam('q', event.target.value)}
              />
            </div>

            <div className="t-field">
              <label className="t-label" htmlFor="offer-status-filter">
                الحالة
              </label>
              <select
                id="offer-status-filter"
                className="t-input"
                value={status}
                onChange={(event) => setParam('status', event.target.value)}
              >
                <option value="all">كل الحالات</option>
                {STATUS_ORDER.map((value) => (
                  <option key={value} value={value}>
                    {STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>

            <div className="t-field">
              <label className="t-label" htmlFor="offer-district-filter">
                الحي
              </label>
              <select
                id="offer-district-filter"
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

            <div className="t-field">
              <label className="t-label" htmlFor="offer-from">
                من تاريخ
              </label>
              <DateField
                id="offer-from"
                className="t-input"
                dir="ltr"
                value={from}
                onChange={(event) => setParam('from', event.target.value)}
              />
            </div>

            <div className="t-field">
              <label className="t-label" htmlFor="offer-to">
                إلى تاريخ
              </label>
              <DateField
                id="offer-to"
                className="t-input"
                dir="ltr"
                value={to}
                onChange={(event) => setParam('to', event.target.value)}
              />
            </div>
          </FilterBar>
        </div>

        {offers.isError && (
          <div className="t-card-body">
            <div className="t-alert" role="alert">
              {errorMessage(offers.error)}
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

        {offers.isLoading ? (
          <div className="t-table-wrap">
            <table className="t-table">
              <tbody>
                {[0, 1, 2, 3, 4].map((row) => (
                  <tr key={row}>
                    {[0, 1, 2, 3, 4, 5].map((cell) => (
                      <td key={cell}>
                        <span
                          className={`t-skeleton ${
                            cell > 2 ? 't-skeleton-cell-sm' : 't-skeleton-cell'
                          }`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !offers.isError && rows.length === 0 ? (
          <div className="t-empty">
            <div className="t-empty-title">
              {showHidden
                ? 'لا توجد عروض مخفية'
                : hasFilters
                  ? 'لا توجد عروض مطابقة للفلاتر'
                  : 'لا توجد عروض بعد'}
            </div>
            <div>
              {showHidden
                ? 'كل العروض ظاهرة. زر «إخفاء» في أي صف ينقل العرض إلى هنا.'
                : hasFilters
                  ? 'غيّر الحالة أو الحي أو الفترة لعرض عروض أخرى.'
                  : 'العرض يظهر هنا بعد تحويل الفرصة إلى عميل محتمل وتسجيل قيمته وتاريخه. ابدأ من شاشة الفرص: حوّل الفرصة إلى عميل محتمل، ثم أنشئ عرضه من هنا.'}
            </div>
            <div className="t-empty-action">
              {hasFilters ? (
                <button type="button" className="t-btn" onClick={clearFilters}>
                  مسح الفلاتر
                </button>
              ) : (
                <Link className="t-btn" to="/opportunities">
                  الذهاب إلى الفرص
                </Link>
              )}
            </div>
          </div>
        ) : (
          !offers.isError && (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th scope="col">الفرصة</th>
                    <th scope="col">العميل</th>
                    <th scope="col">المبلغ</th>
                    <th scope="col" className="t-col-status">الحالة</th>
                    <th scope="col">تاريخ الإرسال</th>
                    <th scope="col">آخر متابعة</th>
                    <th scope="col" className="t-col-actions">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((offer) => {
                    const opportunity = opportunityByLead.get(offer.leadId);
                    const hiding = hide.isPending && hide.variables === offer.id;
                    const deleting = remove.isPending && remove.variables === offer.id;
                    // اسم الفرصة هو اللي يعرّف العرض. الخادم بيبعته مع العرض،
                    // والخريطة المحلية تفضل احتياطيًا.
                    // الاسم بييجي مع العرض من الخادم؛ الخريطة المحلية احتياطي.
                    const opportunityName =
                      offer.lead.opportunity?.name ?? opportunity?.name ?? '—';
                    const lastAction = lastActionOf(offer);
                    return (
                      <tr key={offer.id}>
                        <td className="t-cell-name" data-label="الفرصة">
                          <Link to={`/offers/${offer.id}`}>{opportunityName}</Link>
                          {offer.hidden && <span className="t-badge t-badge-late">مخفي</span>}
                          <div className="t-hint">{offer.offerNo}</div>
                        </td>
                        <td className="t-cell-meta" data-label="العميل">
                          <div>{offer.lead.clientName}</div>
                          {offer.customerRejectedBefore && (
                            <span className="t-badge t-badge-late">رفض سابق</span>
                          )}
                          <div className="t-hint">{districtName(offer.lead.districtId)}</div>
                          <button
                            type="button"
                            className="t-btn t-btn-sm t-btn-ghost"
                            onClick={() =>
                              setHistoryFor({
                                phone: offer.lead.phone,
                                name: offer.lead.clientName,
                              })
                            }
                            aria-label={`سجل العميل ${offer.lead.clientName}`}
                          >
                            السجل
                          </button>
                        </td>
                        <td className="t-cell-amount t-cell-nowrap" data-label="المبلغ">
                          <span className="t-cell-nowrap">{money(offer.amount)} ر.س</span>
                        </td>
                        <td className="t-cell-status" data-label="الحالة">
                          <div className="t-row-actions t-row-actions-wrap" style={{ gap: 'var(--space-2)' }}>
                            <OfferStatusBadge status={offer.status} />
                            <Rule72Chip
                              status={offer.status}
                              sentAt={offer.sentAt}
                              remainingSeconds={offer.remainingSeconds}
                              ruleHours={offer.ruleHours}
                            />
                            <MandatoryChip
                              status={offer.status}
                              mandatoryRemaining={offer.mandatoryRemaining}
                            />
                          </div>
                        </td>
                        <td className="t-cell-date" data-label="تاريخ الإرسال">
                          {offer.sentAt ? formatDate(offer.sentAt) : 'لم يُرسل'}
                        </td>
                        <td className="t-cell-meta t-cell-hide-phone" data-label="آخر متابعة">
                          <div className="t-cell-nowrap">{formatDate(lastAction)}</div>
                        </td>
                        <td className="t-cell-actions" data-label="إجراءات">
                          <div className="t-row-actions">
                            <Link className="t-btn t-btn-sm" to={`/offers/${offer.id}`}>
                              فتح
                            </Link>
                            <button
                              type="button"
                              className="t-btn t-btn-sm"
                              onClick={() => handleHide(offer)}
                              disabled={hiding || deleting}
                              aria-label={`${offer.hidden ? 'إظهار' : 'إخفاء'} عرض ${offer.offerNo}`}
                            >
                              <IconEye />
                              {hiding ? 'جارٍ…' : offer.hidden ? 'إظهار' : 'إخفاء'}
                            </button>
                            <button
                              type="button"
                              className="t-btn t-btn-danger t-btn-sm"
                              onClick={() => handleDelete(offer)}
                              disabled={deleting || hiding}
                              aria-label={`حذف عرض ${offer.offerNo}`}
                            >
                              <IconTrash />
                              {deleting ? 'جارٍ الحذف…' : 'حذف'}
                            </button>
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
      </div>

      <p className="t-hint">
        الفترة والحي والحالة تُفلتر على الخادم، والفلاتر محفوظة في عنوان الصفحة فتبقى عند التنقل بين
        الشاشات.
      </p>

      {historyFor && (
        <CustomerHistoryModal
          phone={historyFor.phone}
          name={historyFor.name}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  );
}
