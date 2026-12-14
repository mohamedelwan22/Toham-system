import { describe, expect, it } from 'vitest';
import {
  elapsedHours,
  mandatoryComplete,
  mandatoryRemaining,
  reminderDue,
} from '../backend/src/lib/rule72';

const H = 60 * 60 * 1000;
const base = new Date('2026-12-01T09:00:00.000Z');
const at = (hours: number) => new Date(base.getTime() + hours * H);

describe('قاعدة الـ72 ساعة من وقت الإرسال', () => {
  it('لا يُطلق التذكير قبل مرور 72 ساعة', () => {
    expect(reminderDue(base, [], at(71.9))).toBe(false);
  });

  it('يُطلق التذكير عند 72 ساعة بالضبط', () => {
    expect(reminderDue(base, [], at(72))).toBe(true);
  });

  it('المتابعة لا تصفّر المهلة: العدّاد من الإرسال فقط', () => {
    const followups = [{ seq: 1, date: at(70) }];
    // 100 ساعة من الإرسال، والمتابعة الأولى اتسجلت عند 70.
    expect(reminderDue(base, followups, at(100))).toBe(true);
    expect(reminderDue(base, followups, at(71))).toBe(false);
  });

  it('لا يُطلق التذكير بعد إتمام المتابعة الثالثة', () => {
    const followups = [
      { seq: 1, date: at(5) },
      { seq: 2, date: at(20) },
      { seq: 3, date: at(40) },
    ];
    expect(reminderDue(base, followups, at(200))).toBe(false);
  });

  it('المنقضي يُحسب من الإرسال بالساعات الكاملة', () => {
    expect(elapsedHours(base, at(76.4))).toBe(76);
  });

  it('بلا وقت إرسال لا يوجد عدّاد ولا تذكير', () => {
    expect(elapsedHours(null)).toBeNull();
    expect(reminderDue(null, [])).toBe(false);
  });
});

describe('عدّاد المتابعات الإلزامية', () => {
  it('يبدأ بثلاث متابعات وينقص مع كل واحدة', () => {
    expect(mandatoryRemaining([])).toBe(3);
    expect(mandatoryRemaining([{ seq: 1, date: at(1) }])).toBe(2);
    expect(
      mandatoryRemaining([
        { seq: 1, date: at(1) },
        { seq: 2, date: at(2) },
      ])
    ).toBe(1);
    expect(
      mandatoryRemaining([
        { seq: 1, date: at(1) },
        { seq: 2, date: at(2) },
        { seq: 3, date: at(3) },
      ])
    ).toBe(0);
  });

  it('المتابعة الإضافية لا تُحسب من الثلاثة', () => {
    const followups = [
      { seq: 1, date: at(1) },
      { seq: 2, date: at(2) },
      { seq: 4, date: at(3) },
    ];
    expect(mandatoryRemaining(followups)).toBe(1);
    expect(mandatoryComplete(followups)).toBe(false);
  });
});
