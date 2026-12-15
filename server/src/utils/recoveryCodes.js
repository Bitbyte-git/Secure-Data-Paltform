import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_BYTES = 12;
const RECOVERY_KEY_LENGTH = 64;

function normalizeCode(code) {
  return String(code || "").replace(/[^a-z0-9]/giu, "").toUpperCase();
}

export function generateRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const value = crypto.randomBytes(RECOVERY_CODE_BYTES).toString("hex");
    return value.match(/.{1,6}/gu).join("-").toUpperCase();
  });
}

export async function hashRecoveryCodes(codes) {
  const hashes = [];
  for (const code of codes) {
    const salt = crypto.randomBytes(16);
    const digest = await scrypt(
      normalizeCode(code),
      salt,
      RECOVERY_KEY_LENGTH,
      { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
    );
    hashes.push(`scrypt$${salt.toString("base64url")}$${digest.toString("base64url")}`);
  }
  return hashes;
}

export async function findMatchingRecoveryCode(code, hashes) {
  const normalized = normalizeCode(code);
  if (!/^[A-F0-9]{24}$/u.test(normalized)) return null;

  for (const storedHash of hashes) {
    const [algorithm, saltValue, digestValue] = storedHash.split("$");
    if (algorithm !== "scrypt" || !saltValue || !digestValue) continue;

    const salt = Buffer.from(saltValue, "base64url");
    const expected = Buffer.from(digestValue, "base64url");
    const actual = await scrypt(normalized, salt, expected.length, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    if (
      expected.length === actual.length &&
      crypto.timingSafeEqual(expected, actual)
    ) {
      return storedHash;
    }
  }
  return null;
}
