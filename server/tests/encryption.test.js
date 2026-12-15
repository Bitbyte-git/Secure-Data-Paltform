import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decryptWithAesGcm,
  encryptWithAesGcm,
  generateDek,
} from "../src/services/encryption/aesGcmService.js";

describe("AES-256-GCM Encryption Service", () => {
  it("encrypts and decrypts valid plaintext with AAD", () => {
    const dek = generateDek();
    const aad = "customer:12345";
    const plaintext = JSON.stringify({ ssn: "123-45-6789", dob: "1990-01-01" });

    const encrypted = encryptWithAesGcm(plaintext, dek, aad);
    assert.equal(encrypted.algorithm, "aes-256-gcm");
    assert.ok(encrypted.ciphertext);
    assert.ok(encrypted.nonce);
    assert.ok(encrypted.authTag);

    const decrypted = decryptWithAesGcm(encrypted, dek, aad);
    assert.equal(decrypted, plaintext);
  });

  it("rejects decryption with an incorrect key", () => {
    const dek1 = generateDek();
    const dek2 = generateDek();
    const encrypted = encryptWithAesGcm("secret", dek1, "ctx");

    assert.throws(() => decryptWithAesGcm(encrypted, dek2, "ctx"));
  });

  it("rejects modified ciphertext", () => {
    const dek = generateDek();
    const encrypted = encryptWithAesGcm("secret-payload", dek, "ctx");
    const buf = Buffer.from(encrypted.ciphertext, "base64");
    buf[0] ^= 0xff;
    encrypted.ciphertext = buf.toString("base64");

    assert.throws(() => decryptWithAesGcm(encrypted, dek, "ctx"));
  });

  it("rejects modified authentication tag", () => {
    const dek = generateDek();
    const encrypted = encryptWithAesGcm("secret-payload", dek, "ctx");
    const tagBuf = Buffer.from(encrypted.authTag, "base64");
    tagBuf[0] ^= 0xff;
    encrypted.authTag = tagBuf.toString("base64");

    assert.throws(() => decryptWithAesGcm(encrypted, dek, "ctx"));
  });

  it("rejects invalid nonce length", () => {
    const dek = generateDek();
    const encrypted = encryptWithAesGcm("secret-payload", dek, "ctx");
    encrypted.nonce = Buffer.from("short").toString("base64");

    assert.throws(() => decryptWithAesGcm(encrypted, dek, "ctx"), /Invalid nonce length/);
  });

  it("generates unique nonces for repeated encryptions", () => {
    const dek = generateDek();
    const nonces = new Set();
    for (let i = 0; i < 50; i++) {
      const { nonce } = encryptWithAesGcm("same-data", dek, "ctx");
      nonces.add(nonce);
    }
    assert.equal(nonces.size, 50);
  });

  it("rejects mismatched AAD", () => {
    const dek = generateDek();
    const encrypted = encryptWithAesGcm("secret-payload", dek, "customer:1");

    assert.throws(() => decryptWithAesGcm(encrypted, dek, "customer:2"));
  });

  it("does not return partial plaintext or expose key material on auth failure", () => {
    const dek = generateDek();
    const secret = "TOP_SECRET_PAYLOAD_12345";
    const encrypted = encryptWithAesGcm(secret, dek, "ctx");
    const tagBuf = Buffer.from(encrypted.authTag, "base64");
    tagBuf[0] ^= 0xff;
    encrypted.authTag = tagBuf.toString("base64");

    let caught = null;
    try {
      decryptWithAesGcm(encrypted, dek, "ctx");
    } catch (err) {
      caught = err;
    }

    assert.ok(caught);
    assert.equal(caught.message.includes(secret), false);
    assert.equal(caught.message.includes(dek.toString("hex")), false);
  });
});
