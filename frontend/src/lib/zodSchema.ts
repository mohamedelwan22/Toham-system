// Saudi phone validation regex per PRD
// Matches: 05... or 9665... or +9665... followed by 8 digits
// Normalizes +9665 and 9665 to 05 before saving
export const SAUDI_PHONE_REGEX = /^(?:05|9665|\+9665)\d{8}$/;

/**
 * Normalizes a Saudi phone number to the internal format (05...).
 * Strips +9665 or 9665 prefix and prepends 05.
 */
export function normalizeSaudiPhone(phone: string): string {
  // Remove any whitespace
  const cleaned = phone.trim().replace(/\s/g, '');

  // If already starts with 05, return as-is
  if (/^05\d{8}$/.test(cleaned)) {
    return cleaned;
  }

  // If starts with 9665 (without +), normalize to 05...
  if (/^9665\d{8}$/.test(cleaned)) {
    return '05' + cleaned.slice(4);
  }

  // If starts with +9665, normalize to 05...
  if (/^\+9665\d{8}$/.test(cleaned)) {
    return '05' + cleaned.slice(5);
  }

  // If matches the full international format, extract and normalize
  const match = cleaned.match(/^\+9665\d{8}$/);
  if (match) {
    return '05' + cleaned.slice(5);
  }

  return cleaned;
}

/**
 * Validates a Saudi phone number using the official regex.
 * Returns the normalized phone number if valid, or null if invalid.
 */
export function validateSaudiPhone(phone: string): string | null {
  const normalized = normalizeSaudiPhone(phone);
  if (/^05\d{8}$/.test(normalized)) {
    return normalized;
  }
  return null;
}