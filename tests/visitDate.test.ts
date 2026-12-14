import { describe, expect, it } from 'vitest';
import {
  checkVisitDate,
  dateOnlyIn,
  formatDateOnly,
  parseDateOnly,
  registrationDate,
  VISIT_DATE_INVALID,
  VISIT_DATE_REQUIRED,
} from '../backend/src/lib/visitDate';

/**
 * FR-02 / T022 — تاريخ الزيارة هو تاريخ التسجيل نفسه.
 *
 * The rule is about calendar days in the business timezone, so these tests pin
 * both the clock and the zone. Riyadh is UTC+3 all year, which makes the day
 * boundary easy to state: 21:00Z is already tomorrow in Riyadh.
 */

const RIYADH = 'Asia/Riyadh';
const LATE_EVENING_UTC = new Date('2026-12-14T22:30:00.000Z'); // 01:30 on the 15th in Riyadh

describe('يوم التسجيل', () => {
  it('يُحسب بيوم المنطقة الزمنية لا بيوم UTC', () => {
    expect(dateOnlyIn(LATE_EVENING_UTC, RIYADH)).toBe('2026-12-15');
    expect(dateOnlyIn(LATE_EVENING_UTC, 'UTC')).toBe('2026-12-14');
  });

  it('تاريخ التسجيل هو يوم اللحظة الحالية', () => {
    expect(registrationDate(new Date('2026-12-14T09:00:00.000Z'), RIYADH)).toBe('2026-12-14');
    expect(registrationDate(LATE_EVENING_UTC, RIYADH)).toBe('2026-12-15');
  });

  it('يُطبع التاريخ بصيغة يوم/شهر/سنة', () => {
    expect(formatDateOnly('2026-12-14')).toBe('14/12/2026');
  });
});

describe('قراءة تاريخ الزيارة', () => {
  it('يقبل يومًا حقيقيًا', () => {
    expect(parseDateOnly('2026-12-14')?.toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });

  it('يرفض صيغة غير صحيحة', () => {
    expect(parseDateOnly('14/12/2026')).toBeNull();
    expect(parseDateOnly('2026-2-3')).toBeNull();
    expect(parseDateOnly('')).toBeNull();
  });

  it('يرفض يومًا غير موجود في التقويم', () => {
    expect(parseDateOnly('2026-02-31')).toBeNull();
    expect(parseDateOnly('2026-13-01')).toBeNull();
  });
});

describe('شرط أن تاريخ الزيارة هو تاريخ التسجيل', () => {
  const now = new Date('2026-12-14T09:00:00.000Z');

  it('يقبل يوم التسجيل نفسه ويُعيد منتصف اليوم نفسه', () => {
    const result = checkVisitDate('2026-12-14', now, RIYADH);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.date.toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });

  it('يرفض الأمس ويقول للمندوب ما هو تاريخ التسجيل', () => {
    const result = checkVisitDate('2026-12-13', now, RIYADH);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('تاريخ التسجيل');
      expect(result.error).toContain('14/12/2026');
    }
  });

  it('يرفض تاريخًا في المستقبل', () => {
    const result = checkVisitDate('2026-12-15', now, RIYADH);
    expect(result.ok).toBe(false);
  });

  it('يقبل اليوم التالي لتغير اليوم في المنطقة الزمنية', () => {
    // 22:30Z is already 01:30 on the 15th in Riyadh, so the 15th is the registration day.
    expect(checkVisitDate('2026-12-14', LATE_EVENING_UTC, RIYADH).ok).toBe(false);
    expect(checkVisitDate('2026-12-15', LATE_EVENING_UTC, RIYADH).ok).toBe(true);
  });

  it('يرفض التاريخ الفارغ وغير النصي', () => {
    const empty = checkVisitDate('', now, RIYADH);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe(VISIT_DATE_REQUIRED);

    const missing = checkVisitDate(undefined, now, RIYADH);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe(VISIT_DATE_REQUIRED);
  });

  it('يرفض يومًا غير موجود في التقويم', () => {
    const result = checkVisitDate('2026-02-31', now, RIYADH);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(VISIT_DATE_INVALID);
  });
});
