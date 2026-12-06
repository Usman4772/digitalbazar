/** Pakistani mobile: 03XXXXXXXXX (11 digits). */
const PK_MOBILE = /^03\d{9}$/;

export function digitsOnly(value: string) {
  return value.replace(/\D/g, '');
}

/** Normalize to 03XXXXXXXXX when possible. */
export function normalizePakistaniPhone(value: string): string | null {
  let digits = digitsOnly(value);

  if (digits.startsWith('92') && digits.length === 12) {
    digits = `0${digits.slice(2)}`;
  }

  if (digits.startsWith('920') && digits.length === 13) {
    digits = `0${digits.slice(3)}`;
  }

  if (!PK_MOBILE.test(digits)) return null;
  return digits;
}

export const PAKISTANI_PHONE_MESSAGE =
  'Enter a valid 11-digit Pakistani mobile number (e.g. 03001234567)';
