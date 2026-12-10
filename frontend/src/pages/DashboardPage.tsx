import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import StatusBadge from '../components/StatusBadge';

type DashboardData = {
  approvedTotal: number;
  targetAmount: number;
  achievement: number;
  pendingOffers: number;
  overdueOffers: number;
  notesDue: number;
  todaysVisits: Array<{
    id: string;
    name: string;
    status: string;
    result: string;
    district: { name: string };
  }>;
  plannedDistricts: Array<{ id: string; name: string; plannedVisitDate: string | null }>;
};

const money = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => {
      const res = await api.get('/dashboard');
      return res.data.data as DashboardData;
    },
  });

  if (isLoading) return <p className="page-lead">جارٍ التحميل…</p>;
  if (error) return <p className="err">{errorMessage(error)}</p>;
  if (!data) return null;

  return (
    <>
      <h1 className="page-title">لوحة التحكم</h1>
      <p className="page-lead">
        المبلغ المعتمد ونسبة التحقيق، وما يحتاج إجراءً الآن، وأعمال اليوم وتذكيراته.
      </p>

      <div className="kpis">
        <div className="kpi hi">
          <div className="kpi-label">المبلغ المعتمد</div>
          <div className="kpi-value">
            {money(data.approvedTotal)} <small>ر.س</small>
          </div>
          <div className="kpi-sub">إجمالي التعميدات المسجلة</div>
        </div>

        <div className="kpi">
          <div className="kpi-label">نسبة التحقيق</div>
          <div className="kpi-value">
            {data.achievement.toFixed(1)}
            <small>%</small>
          </div>
          <div className="track">
            <i style={{ width: `${Math.min(100, data.achievement)}%` }} />
          </div>
          <div className="kpi-sub">من مستهدف {money(data.targetAmount)} ر.س</div>
        </div>

        <div className="kpi">
          <div className="kpi-label">عروض قيد المتابعة</div>
          <div className="kpi-value">{data.pendingOffers}</div>
          <div className="kpi-sub">
            {data.overdueOffers > 0 ? (
              <span className="tag" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {data.overdueOffers} انتهت مهلة ٧٢ ساعة
              </span>
            ) : (
              'كل العروض داخل المهلة'
            )}
          </div>
        </div>

        <div className="kpi">
          <div className="kpi-label">تذكيرات اليوم</div>
          <div className="kpi-value">{data.notesDue}</div>
          <div className="kpi-sub">ملاحظات ومتابعات مستحقة</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>أعمال اليوم</h2>
          <span className="chip">{data.todaysVisits.length} زيارة</span>
        </div>
        {data.todaysVisits.length === 0 ? (
          <div className="empty">لا توجد زيارات مسجلة اليوم بعد.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>الفرصة</th>
                <th>الحي</th>
                <th>النتيجة</th>
                <th>الحالة</th>
              </tr>
            </thead>
            <tbody>
              {data.todaysVisits.map((visit) => (
                <tr key={visit.id}>
                  <td>
                    <div className="cell-strong">{visit.name}</div>
                  </td>
                  <td>{visit.district?.name}</td>
                  <td>{visit.result}</td>
                  <td>
                    <StatusBadge status={visit.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
