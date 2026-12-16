import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { validateEmployeePublicKey } from "../src/services/devices/publicKeyValidationService.js";

function exportPublicKey(namedCurve) {
  const { publicKey } = crypto.generateKeyPairSync("ec", { namedCurve });
  return publicKey.export({ type: "spki", format: "pem" });
}

describe("Employee device public-key validation", () => {
  it("accepts and preserves a P-256 SPKI PEM public key", () => {
    const publicKeyPem = exportPublicKey("prime256v1");

    assert.deepEqual(validateEmployeePublicKey(publicKeyPem), {
      publicKeyPem,
      curve: "P-256",
      algorithm: "DHKEM(P-256,HKDF-SHA256)",
      fingerprint: crypto
        .createHash("sha256")
        .update(
          crypto.createPublicKey(publicKeyPem).export({
            type: "spki",
            format: "der",
          })
        )
        .digest("hex"),
    });
  });

  it("rejects unsupported curves and non-EC keys", () => {
    assert.throws(
      () => validateEmployeePublicKey(exportPublicKey("secp384r1")),
      /P-256/
    );

    const { publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    assert.throws(
      () =>
        validateEmployeePublicKey(
          publicKey.export({ type: "spki", format: "pem" })
        ),
      /P-256/
    );
  });

  it("rejects certificate, malformed PEM, and invalid base64 input", () => {
    const { privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    assert.throws(
      () =>
        validateEmployeePublicKey(
          "-----BEGIN CERTIFICATE-----\nAQID\n-----END CERTIFICATE-----\n"
        ),
      /SPKI PEM/
    );
    assert.throws(
      () =>
        validateEmployeePublicKey(
          privateKey.export({ type: "pkcs8", format: "pem" })
        ),
      /SPKI PEM/
    );
    assert.throws(
      () =>
        validateEmployeePublicKey(
          "-----BEGIN PUBLIC KEY-----\n%%%not-base64%%%\n-----END PUBLIC KEY-----\n"
        ),
      /SPKI PEM|base64/
    );
    assert.throws(() => validateEmployeePublicKey("not a key"));
  });
});
