import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;

export function encodeBase32(buffer) {
  let accumulator = 0;
  let bits = 0;
  let encoded = "";

  for (const byte of buffer) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += BASE32_ALPHABET[(accumulator >> bits) & 31];
      accumulator &= (1 << bits) - 1;
    }
  }

  if (bits > 0) {
    encoded += BASE32_ALPHABET[(accumulator << (5 - bits)) & 31];
  }
  return encoded;
}

function decodeBase32(value) {
  const normalized = value.toUpperCase().replace(/=+$/u, "").replace(/\s/gu, "");
  if (!normalized || !/^[A-Z2-7]+$/u.test(normalized)) {
    throw new Error("Invalid Base32 TOTP secret");
  }

  let accumulator = 0;
  let bits = 0;
  const bytes = [];
  for (const character of normalized) {
    accumulator = (accumulator << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >> bits) & 255);
      accumulator &= (1 << bits) - 1;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return encodeBase32(crypto.randomBytes(20));
}

export function generateTotpCode(secret, counter) {
  const key = decodeBase32(secret);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  try {
    const digest = crypto
      .createHmac("sha1", key)
      .update(counterBuffer)
      .digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
  } finally {
    key.fill(0);
    counterBuffer.fill(0);
  }
}

export function verifyTotp(secret, code, now = Date.now(), window = 1) {
  if (typeof code !== "string" || !/^\d{6}$/u.test(code)) {
    return null;
  }

  const currentCounter = Math.floor(
    now / (TOTP_PERIOD_SECONDS * 1000)
  );
  const candidate = Buffer.from(code, "ascii");

  for (let offset = -window; offset <= window; offset += 1) {
    const counter = currentCounter + offset;
    if (counter < 0) continue;

    const expected = Buffer.from(generateTotpCode(secret, counter), "ascii");
    if (crypto.timingSafeEqual(candidate, expected)) {
      return counter;
    }
  }
  return null;
}

export function buildTotpProvisioningUri(email, secret, issuer) {
  const label = `${issuer}:${email}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}
