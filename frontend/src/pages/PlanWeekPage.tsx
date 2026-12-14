import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { PlanWeekScreen } from '../components/dashboard/PlanWeekScreen';

interface District {
  id: string;
  name: string;
  city: string;
  targetDate: string | null;
  plannedVisitDate: string | null;
  repId: string | null;
}

export default function PlanWeekPage() {
  const { data: districts, isLoading, error } = useQuery({
    queryKey: ['districts'],
    queryFn: async () => {
      const res = await fetch('/api/districts');
      return res.json();
    },
  });

  if (isLoading) return <div>Loading districts...</div>;
  if (error) return <div>Error loading districts</div>;

  return <PlanWeekScreen districts={districts ?? []} />;
}