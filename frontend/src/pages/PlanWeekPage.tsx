import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { PlanWeekScreen } from '../components/dashboard/PlanWeekScreen';

interface District {
  id: string;
  name: string;
  city: string;
  targetDate: string | null;
  plannedVisitDate: string | null;
  repId: string | null;
  /** upcoming / due / late / done, decided by the API from the reminder. */
  reminderStatus?: string | null;
  reminder?: { scheduledFor: string; doneAt: string | null } | null;
}

export default function PlanWeekPage() {
  const { data: districts, isLoading, error } = useQuery({
    queryKey: ['districts'],
    queryFn: async () => {
      const res = await api.get('/districts');
      return res.data.data as District[];
    },
  });

  if (isLoading) return <div className="t-hint">جارٍ تحميل الأحياء…</div>;
  if (error) return <div className="t-hint">تعذر تحميل الأحياء.</div>;

  return <PlanWeekScreen districts={districts ?? []} />;
}
