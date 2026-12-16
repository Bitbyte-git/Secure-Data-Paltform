import crypto from "node:crypto";

const SPKI_PEM_PATTERN =
  /^-----BEGIN PUBLIC KEY-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END PUBLIC KEY-----\r?\n?$/u;

export function validateEmployeePublicKey(publicKeyPem) {
  if (typeof publicKeyPem !== "string" || publicKeyPem.length > 2048) {
    throw new TypeError("publicKeyPem must be an SPKI PEM public key");
  }

  const match = SPKI_PEM_PATTERN.exec(publicKeyPem);
  if (!match) {
    throw new Error("Public key must use X.509 SPKI PEM encoding");
  }

  const encoded = match[1].replace(/[\r\n]/gu, "");
  const der = Buffer.from(encoded, "base64");
  if (!encoded || der.toString("base64") !== encoded) {
    throw new Error("Public key contains invalid base64 data");
  }

  let key;
  try {
    key = crypto.createPublicKey({ key: publicKeyPem, format: "pem" });
  } catch {
    throw new Error("Public key is malformed");
  }

  if (
    key.type !== "public" ||
    key.asymmetricKeyType !== "ec" ||
    key.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  ) {
    throw new Error("Public key must use the P-256 (secp256r1) curve");
  }

  return {
    publicKeyPem,
    curve: "P-256",
    algorithm: "DHKEM(P-256,HKDF-SHA256)",
    fingerprint: crypto.createHash("sha256").update(der).digest("hex"),
  };
}
