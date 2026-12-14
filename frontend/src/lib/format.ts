// Every screen prints money and dates through these two helpers, so the same
// value never shows up as 84,000 on one page and 84,000.00 on another, and a
// date never flips to yyyy/mm/dd inside Arabic text.

const pad = (value: number): string => String(value).padStart(2, '0');

/** 84000 -> "84,000.00" — Latin digits, two decimals, grouped. */
export const formatMoney = (value: string | number): string =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));

/** A whole number with grouping and no decimals: counts, percentages. */
export const formatCount = (value: string | number): string =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number(value));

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
