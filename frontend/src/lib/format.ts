// Every screen prints money and dates through these two helpers, so the same
// value never shows up as 84,000 on one page and 84,000.00 on another, and a
// date never flips to yyyy/mm/dd inside Arabic text.

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * 84000 -> "84,000"; 84000.5 -> "84,000.50".
 *
 * Latin digits, grouped, and no trailing ".00": a whole amount reads as a
 * whole amount on every screen, and a part amount keeps its two decimals.
 */
export const formatMoney = (value: string | number): string => {
  const amount = Number(value);
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
};

/**
 * A whole number with grouping and no decimals: counts, percentages.
 * Anything that is not a finite number reads as 0, so a missing or unexpected
 * field can never print "NaN" in a card.
 */
export const formatCount = (value: string | number | null | undefined): string => {
  const n = Number(value);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number.isFinite(n) ? n : 0);
};

/**
 * dd/MM/yyyy with Latin digits. A date-only string ("2026-12-14") is read as a
 * calendar day and never shifted by a timezone; a timestamp is read in local
 * time. Anything unreadable becomes an em dash rather than "Invalid Date".
 */
export const formatDate = (value: string | Date | null | undefined): string => {
  if (value === null || value === undefined || value === '') return '—';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [year, month, day] = raw.split('-');
    return `${day}/${month}/${year}`;
  }
  const date = value instanceof Date ? value : new Date(raw);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
};

/** The 24h clock of a timestamp, local time: "06:00". */
export const formatTime = (value: string | Date): string => {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** dd/MM only, for compact chips where the year is already known. */
export const formatShortDate = (value: string | Date | null | undefined): string => {
  const full = formatDate(value);
  return full === '—' ? full : full.slice(0, 5);
};
