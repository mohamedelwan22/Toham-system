import { formatCount } from './format';

/**
 * Arabic counted noun: 0, 1, 2, 3-10 and 11+ each take their own form, so a
 * screen never prints "1 عروض" or "5 فرصة". The number is always Latin digits,
 * matching every other figure in the product.
 */
export function counted(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 0) return `لا ${few}`;
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${formatCount(n)} ${few}`;
  return `${formatCount(n)} ${many}`;
}
