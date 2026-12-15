import crypto from "node:crypto";

export const ALGORITHM = "aes-256-gcm";
export const DEK_BYTES = 32; // 256-bit key
export const NONCE_BYTES = 12; // 96-bit nonce
export const AUTH_TAG_BYTES = 16; // 128-bit authentication tag

export function generateDek() {
  return crypto.randomBytes(DEK_BYTES);
}

function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== DEK_BYTES) {
    throw new Error(`Invalid encryption key: expected ${DEK_BYTES}-byte Buffer`);
  }
}

export function encryptWithAesGcm(plaintext, key, aad = "") {
  validateKey(key);
  if (typeof plaintext !== "string") {
    throw new Error("Plaintext must be a UTF-8 string");
  }

  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, nonce, {
    authTagLength: AUTH_TAG_BYTES,
  });

  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: authTag.toString("base64"),
    algorithm: ALGORITHM,
  };
}

export function decryptWithAesGcm(
  { ciphertext, nonce, authTag, algorithm = ALGORITHM },
  key,
  aad = ""
) {
  validateKey(key);
  if (algorithm !== ALGORITHM) {
    throw new Error(`Unsupported algorithm: ${algorithm}`);
  }

  const nonceBuf = Buffer.from(nonce, "base64");
  if (nonceBuf.length !== NONCE_BYTES) {
    throw new Error(`Invalid nonce length: expected ${NONCE_BYTES} bytes`);
  }

  const tagBuf = Buffer.from(authTag, "base64");
  if (tagBuf.length !== AUTH_TAG_BYTES) {
    throw new Error(`Invalid authTag length: expected ${AUTH_TAG_BYTES} bytes`);
  }

  const ciphertextBuf = Buffer.from(ciphertext, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, nonceBuf, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAuthTag(tagBuf);

  if (aad) {
    decipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const decrypted = Buffer.concat([
    decipher.update(ciphertextBuf),
    decipher.final(),
  ]);

  const result = decrypted.toString("utf8");
  decrypted.fill(0);
  return result;
}
