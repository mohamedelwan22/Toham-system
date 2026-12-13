import { describe, expect, it } from 'vitest';
import { elapsedHours, latestActionAt, reminderDue } from '../backend/src/lib/rule72';

const H = 60 * 60 * 1000;
const base = new Date('2026-12-01T09:00:00.000Z');
const at = (hours: number) => new Date(base.getTime() + hours * H);

describe('قاعدة الـ72 ساعة', () => {
  it('العدّاد يبدأ من وقت الإرسال عندما لا توجد متابعات', () => {
    expect(latestActionAt(base, [])?.toISOString()).toBe(base.toISOString());
  });

  it('العدّاد يبدأ من أحدث متابعة مسجلة', () => {
    const followups = [
      { seq: 1, date: at(10) },
      { seq: 2, date: at(30) },
    ];
    // Latest action is seq 2 at 30 hours
    expect(latestActionAt(base, followups)?.toISOString()).toBe(at(30).toISOString());
  });

  it('لا يُطلق التذكير قبل مرور 72 ساعة', () => {
    expect(reminderDue(base, [], at(71.9))).toBe(false);
  });

  it('يُطلق التذكير عند 72 ساعة بالضبط', () => {
    expect(reminderDue(base, [], at(72))).toBe(true);
  });

  it('لا يُطلق التذكير بعد إتمام المتابعة الثالثة', () => {
    const followups = [
      { seq: 1, date: at(5) },
      { seq: 2, date: at(20) },
      { seq: 3, date: at(40) },
    ];
    expect(reminderDue(base, followups, at(200))).toBe(false);
  });

  it('المتابعة الأولى تصفّر المهلة', () => {
    const followups = [{ seq: 1, date: at(70) }];
    expect(reminderDue(base, followups, at(100))).toBe(false);
    expect(reminderDue(base, followups, at(142))).toBe(true);
  });

  it('المنقضي يُحسب بالساعات الكاملة', () => {
    expect(elapsedHours(base, at(76.4))).toBe(76);
  });

  it('بلا وقت إرسال لا يوجد عدّاد', () => {
    expect(elapsedHours(null)).toBeNull();
    expect(reminderDue(null, [])).toBe(false);
  });
});
