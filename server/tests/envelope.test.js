import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decryptCustomerPayload,
  encryptCustomerPayload,
} from "../src/services/encryption/envelopeEncryptionService.js";

describe("Envelope Encryption Service", () => {
  it("encrypts and decrypts customer payload using local KEK provider", async () => {
    const sensitivePayload = {
      nationalId: "999-88-7777",
      dateOfBirth: "1988-05-14",
      address: "100 Enterprise Way, Suite 400",
      bankAccount: "US00-1234-5678-9012",
    };

    const record = await encryptCustomerPayload(
      sensitivePayload,
      "customer:65f1a2b3c4d5e6f7a8b9c0d1",
      "local"
    );

    assert.equal(record.algorithm, "aes-256-gcm");
    assert.ok(record.wrappedDek);
    assert.ok(record.ciphertext);
    assert.equal(record.ciphertext.includes("999-88-7777"), false);

    const decrypted = await decryptCustomerPayload(record, "local");
    assert.deepEqual(decrypted, sensitivePayload);
  });

  it("rejects tampered wrapped DEK", async () => {
    const record = await encryptCustomerPayload(
      { nationalId: "111-22-3333" },
      "customer:test",
      "local"
    );

    const parsed = JSON.parse(record.wrappedDek);
    const buf = Buffer.from(parsed.ciphertext, "base64");
    buf[0] ^= 0xff;
    parsed.ciphertext = buf.toString("base64");
    record.wrappedDek = JSON.stringify(parsed);

    await assert.rejects(() => decryptCustomerPayload(record, "local"));
  });
});
