import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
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
  const { user } = useAuth();

  const { data: districts, isLoading, error } = useQuery({
    queryKey: ['districts'],
    queryFn: async () => {
      const res = await api.get('/districts');
      return res.data.data as District[];
    },
    // No !!repId gate - backend scopes by token automatically
  });

  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});

  useEffect(() => {
    if (districts) {
      const acc: Record<string, string> = {};
      districts.forEach((district) => {
        acc[district.id] = district.plannedVisitDate || '';
      });
      setSelectedDates(acc);
    }
  }, [districts]);

  const handleDateChange = (districtId: string, date: string) => {
    setSelectedDates((prev) => ({
      ...prev,
      [districtId]: date,
    }));
  };

  const handleSavePlannedVisit = async () => {
    const promises: Promise<any>[] = [];
    Object.entries(selectedDates).forEach(([districtId, date]) => {
      if (date) {
        promises.push(
          api.patch(`/districts/${districtId}/plan`, { plannedVisitDate: date })
        );
      }
    });
    try {
      await Promise.all(promises);
    } catch (err) {
      // errors handled in individual requests
    }
  };

  if (isLoading) return <div>Loading districts...</div>;
  if (error) return <div>Error loading districts</div>;

  return <PlanWeekScreen districts={districts ?? []} />;
}