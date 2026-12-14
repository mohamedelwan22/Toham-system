import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

interface District {
  id: string;
  name: string;
  city: string;
  targetDate: string | null;
  plannedVisitDate: string | null;
  repId: string | null;
}

interface PlanWeekScreenProps {
  districts: District[];
}

export const PlanWeekScreen = ({ districts }: PlanWeekScreenProps) => {
  const queryClient = useQueryClient();

  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});

  useEffect(() => {
    if (districts) {
      const acc: Record<string, string> = {};
      districts.forEach((district) => {
        acc[district.id] = district.plannedVisitDate ? String(district.plannedVisitDate).slice(0, 10) : '';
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
      queryClient.invalidateQueries({ queryKey: ['districts'] });
    } catch (err) {
      // errors handled in individual requests
    }
  };

  return (
    <div style={{ padding: '20px', fontFamily: 'inherit' }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Plan Week</h3>

      {districts.length === 0 ? (
        <p>No districts found</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', margin: '16px 0' }}>
          <thead>
            <tr>
              <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'left' }}>
                District
              </th>
              <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'right' }}>
                City
              </th>
              <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'left' }}>
                Target Date
              </th>
              <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'left' }}>
                Planned Visit Date
              </th>
              <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'center' }}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {districts.map((district) => (
              <tr key={district.id} style={{ borderBottom: '1px solid #ddd' }}>
                <td style={{ padding: '8px' }}>{district.name}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{district.city}</td>
                <td style={{ padding: '8px', textAlign: 'left' }}>
                  {district.targetDate ? new Date(district.targetDate).toLocaleDateString('ar-SA') : '—'}
                </td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  <input
                    type="date"
                    value={selectedDates[district.id] || ''}
                    onChange={(e) => handleDateChange(district.id, e.target.value)}
                    style={{ width: '100%' }}
                  />
                </td>
                <td style={{ padding: '8px', textAlign: 'center' }}>
                  <button
                    onClick={() => handleSavePlannedVisit()}
                    style={{
                      padding: '4px 8px',
                      background: '#2c3e50',
                      color: 'white',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                  >
                    Save Dates
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};
