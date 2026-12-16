import { describe, expect, it } from 'vitest';
import { approvalTrend } from '../frontend/src/lib/approvalTrend';

const point = (year: number, month: number, approved: number) => ({ year, month, approved });

describe('اتجاه الاعتماد', () => {
  it('لا يرسم شهرًا بدون حركة', () => {
    expect(approvalTrend([])).toBeNull();
    expect(approvalTrend([point(2026, 11, 0), point(2026, 12, Number.NaN)])).toBeNull();
  });

  it('يعرض الشهر الوحيد بشريط كامل ورفيع بدل عمود', () => {
    const december = point(2026, 12, 90400);
    expect(approvalTrend([point(2026, 11, 0), december])).toEqual({
      latest: december,
      peak: december,
      rows: [{ ...december, share: 100 }],
    });
  });

  it('يرتب الشهور ويحافظ على آخر شهر في الرقم الكبير وعلى الأعلى كمقياس للأشرطة', () => {
    const latest = point(2027, 1, 22600);
    const peak = point(2026, 11, 90400);
    expect(approvalTrend([latest, point(2026, 12, 0), peak])).toEqual({
      latest,
      peak,
      rows: [{ ...peak, share: 100 }, { ...latest, share: 25 }],
    });
  });
});
