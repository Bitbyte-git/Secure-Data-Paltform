export function normalizeWhatsAppPhone(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[\s()-]/gu, "");
  const digits = normalized.startsWith("+") ? normalized.slice(1) : normalized;
  return /^[1-9]\d{7,14}$/u.test(digits) ? digits : null;
}
