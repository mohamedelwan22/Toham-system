import { describe, expect, it } from 'vitest';
import { auditChanges, auditDetailText, auditActionLabel } from '../backend/src/lib/auditLabels';
import { compareTimelineDesc } from '../backend/src/lib/timeline';
import { dayTimeInstant } from '../backend/src/lib/day';

describe('تسميات سجل الحركة', () => {
  it('سطر الحركة يقرا بعربي: أسماء حقول عربية وقيم مقروءة', () => {
    const raw = JSON.stringify({
      sentAt: '2026-12-16T22:31:39.389Z',
      opportunityStatus: 'offer_sent',
      leadId: '2cea8aed-4c02-41da-a0b3-a46c0aa1a0ef',
      clientName: 'مدارس الرواد',
    });
    const detail = auditDetailText(raw, null);
    expect(detail).toContain('تاريخ الإرسال: 16/12/2026');
    expect(detail).toContain('حالة الفرصة: عرض مُرسل');
    expect(detail).toContain('العميل: مدارس الرواد');
    expect(detail).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(detail).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(detail).not.toContain('leadId');
  });

  it('الأكواد غير المعروفة ما تطلعش خام', () => {
    expect(auditActionLabel('some_future_action')).toBe('حركة أخرى');
    expect(auditActionLabel('reassign_rep')).toBe('تغيير مندوب');
    const changes = auditChanges(JSON.stringify({ mysteryField: 'mystery_value' }), null);
    expect(changes[0].label).toBe('تفصيل');
    expect(changes[0].before).toBe('قيمة غير معروفة');
  });

  it('الترتيب: صف بتاريخ يوم مابيطلعش فوق حدث متأخر في نفس اليوم', () => {
    const payment = {
      at: '2026-12-17T00:00:00.000Z',
      sortAt: dayTimeInstant('2026-12-17', 0).getTime(),
    };
    const audit = {
      at: '2026-12-16T22:42:00.000Z',
      sortAt: new Date('2026-12-16T22:42:00.000Z').getTime(),
    };
    const sorted = [payment, audit].sort(compareTimelineDesc);
    expect(sorted[0]).toBe(audit);
    expect(sorted[1]).toBe(payment);
  });
});
