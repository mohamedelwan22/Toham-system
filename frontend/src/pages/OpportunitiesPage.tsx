import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api';
import StatusBadge from '../components/StatusBadge';

type Row = {
  id: string;
  name: string;
  visitDate: string;
  result: string;
  status: string;
  district: { name: string };
  lead: { id: string; clientName: string } | null;
};

const fmt = (iso: string) => new Date(iso).toLocaleDateString('ar-EG');

export default function OpportunitiesPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('all');
  const [form, setForm] = useState({ name: '', districtId: '', result: '', visitDate: '' });
  const [showForm, setShowForm] = useState(false);
  const [convertFor, setConvertFor] = useState<Row | null>(null);
  const [client, setClient] = useState({ clientName: '', phone: '' });

  const districts = useQuery({
    queryKey: ['districts'],
    queryFn: async () =>
      (await api.get('/districts')).data.data as Array<{ id: string; name: string }>,
  });

  const list = useQuery({
    queryKey: ['opportunities', status],
    queryFn: async () => {
      const res = await api.get('/opportunities', { params: { status } });
      return res.data.data as { rows: Row[]; total: number; page: number; pages: number };
    },
  });

  const create = useMutation({
    mutationFn: async () => api.post('/opportunities', form),
    onSuccess: () => {
      setForm({ name: '', districtId: '', result: '', visitDate: '' });
      setShowForm(false);
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const convert = useMutation({
    mutationFn: async () => api.post(`/opportunities/${convertFor?.id}/convert`, client),
    onSuccess: () => {
      setConvertFor(null);
      setClient({ clientName: '', phone: '' });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    },
  });

  return (
    <>
      <h1 className="page-title">الفرص</h1>
      <p className="page-lead">
        كل زيارة تُسجل فرصة. الفرصة تبقى فرصة حتى يطلب العميل سعرًا، فتصبح عميلًا محتملًا.
      </p>

      <div className="actions">
        <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
          + فرصة جديدة
        </button>
      </div>

      {showForm && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <h2>فرصة جديدة</h2>
          </div>
          <div style={{ padding: 18, display: 'grid', gap: 12, gridTemplateColumns: '1fr 1fr' }}>
            <div className="field">
              <label>اسم الفرصة *</label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>الحي *</label>
              <select
                value={form.districtId}
                onChange={(e) => setForm({ ...form, districtId: e.target.value })}
              >
                <option value="">اختر الحي</option>
                {districts.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>تاريخ الزيارة *</label>
              <input
                type="date"
                value={form.visitDate}
                onChange={(e) => setForm({ ...form, visitDate: e.target.value })}
              />
            </div>
            <div className="field">
              <label>نتيجة الزيارة *</label>
              <input
                value={form.result}
                onChange={(e) => setForm({ ...form, result: e.target.value })}
              />
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 9 }}>
              <button
                className="btn btn-primary"
                disabled={create.isPending}
                onClick={() => create.mutate()}
              >
                حفظ
              </button>
              <button className="btn btn-ghost" onClick={() => setShowForm(false)}>
                إلغاء
              </button>
            </div>
            {create.isError && <p className="err">{errorMessage(create.error)}</p>}
          </div>
        </div>
      )}

      <div className="filters">
        <div className="field">
          <label>الحالة</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">كل الحالات</option>
            <option value="opportunity">فرصة</option>
            <option value="lead">عميل محتمل</option>
            <option value="offer_sent">عرض مُرسل</option>
            <option value="approved">معتمد</option>
            <option value="rejected">مرفوض</option>
          </select>
        </div>
      </div>

      <div className="card">
        {list.isLoading ? (
          <div className="empty">جارٍ التحميل…</div>
        ) : list.data && list.data.rows.length > 0 ? (
          <>
            <table>
              <thead>
                <tr>
                  <th>اسم الفرصة</th>
                  <th>الحي</th>
                  <th>تاريخ الزيارة</th>
                  <th>النتيجة</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="cell-strong">{row.name}</div>
                      {row.lead && <div className="cell-sub">{row.lead.clientName}</div>}
                    </td>
                    <td>{row.district?.name}</td>
                    <td>{fmt(row.visitDate)}</td>
                    <td>{row.result}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td>
                      {row.status === 'opportunity' && (
                        <button
                          className="btn btn-ghost"
                          style={{ padding: '5px 12px', fontSize: 12 }}
                          onClick={() => {
                            setConvertFor(row);
                            setClient({ clientName: row.name, phone: '' });
                          }}
                        >
                          تحويل
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ padding: '12px 18px', fontSize: 12, color: 'var(--text-muted)' }}>
              {list.data.total} فرصة · الصفحة {list.data.page} من {list.data.pages}
            </div>
          </>
        ) : (
          <div className="empty">لا توجد فرص مطابقة.</div>
        )}
      </div>

      <p style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 12 }}>
        لا يصبح العميل محتملًا إلا عند طلبه سعرًا؛ عندها فقط يُسجل اسمه وجواله.
      </p>

      {convertFor && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h2>تحويل إلى عميل محتمل — {convertFor.name}</h2>
          </div>
          <div style={{ padding: 18, display: 'grid', gap: 12, gridTemplateColumns: '1fr 1fr' }}>
            <div className="field">
              <label>اسم العميل *</label>
              <input
                value={client.clientName}
                onChange={(e) => setClient({ ...client, clientName: e.target.value })}
              />
            </div>
            <div className="field">
              <label>جوال العميل *</label>
              <input
                value={client.phone}
                onChange={(e) => setClient({ ...client, phone: e.target.value })}
              />
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 9 }}>
              <button className="btn btn-primary" onClick={() => convert.mutate()}>
                تحويل
              </button>
              <button className="btn btn-ghost" onClick={() => setConvertFor(null)}>
                إلغاء
              </button>
            </div>
            {convert.isError && <p className="err">{errorMessage(convert.error)}</p>}
          </div>
        </div>
      )}
    </>
  );
}
