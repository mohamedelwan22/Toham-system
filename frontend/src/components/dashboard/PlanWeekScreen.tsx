import React, { useState, useEffect } from 'react';

interface District {
  id: string;
  name: string;
  city: string;
  plannedVisitDate: string | null;
  repId: string | null;
}

interface PlanWeekScreenProps {
  districts: District[];
  repId: string | undefined;
}

export const PlanWeekScreen = ({ districts, repId }: PlanWeekScreenProps) => {
  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});

  useEffect(() => {
    if (districts && districts.length > 0) {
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

  return (
    <div style={{ padding: '20px', fontFamily: 'inherit' }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Plan Week</h3>

      {districts.length === 0 ? (
        <p style={{ margin: '0' }}>No districts found</p>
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
              <th style={{ padding: '8px', border: '1px solid #ddd' }}>
                Planned Visit Date
              </th>
              <th style={{ padding: '8px', border: '1px solid #ddd' }}>
                Set Reminder
              </th>
            </tr>
          </thead>
          <tbody>
            {districts.map((district: District) => (
              <tr key={district.id} style={{ borderBottom: '1px solid #ddd' }}>
                <td style={{ padding: '8px' }}>{district.name}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{district.city}</td>
                <td style={{ padding: '8px' }}>
                  <input
                    type="date"
                    value={selectedDates[district.id] || ''}
                    onChange={(e) => handleDateChange(district.id, e.target.value)}
                    style={{ width: '100%' }}
                  />
                </td>
                <td style={{ padding: '8px' }}>
                  <button style={{ padding: '4px 8px' }} onClick={() => alert('Reminder set')}>
                    Set Reminder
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