import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decryptSecureDocumentPackage,
  encryptSecureDocumentPackage,
} from "../src/services/secureDocumentCrypto.js";

const expectedRecipient = {
  employeeId: "employee-123",
  deviceId: "device-123",
  keyId: "key-123",
  keyVersion: 1,
};
const pdfBytes = new TextEncoder().encode("%PDF-1.7\nEncrypted test fixture");

function toPem(bytes) {
  const base64 = Buffer.from(bytes).toString("base64");
  const lines = base64.match(/.{1,64}/gu).join("\n");
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----\n`;
}

async function createRecipient() {
  const generated = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const [spki, pkcs8] = await Promise.all([
    crypto.subtle.exportKey("spki", generated.publicKey),
    crypto.subtle.exportKey("pkcs8", generated.privateKey),
  ]);
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"]
  );
  return {
    recipientKey: { privateKey, publicKey: generated.publicKey },
    publicKeyPem: toPem(spki),
  };
}

async function encryptFor(recipient, metadata = {}) {
  return encryptSecureDocumentPackage({
    pdfBytes,
    recipientPublicKeyPem: recipient.publicKeyPem,
    documentId: "doc-123",
    employeeId: expectedRecipient.employeeId,
    recipientDeviceId: expectedRecipient.deviceId,
    recipientKeyId: expectedRecipient.keyId,
    recipientKeyVersion: expectedRecipient.keyVersion,
    fileName: "employee-document.pdf",
    createdAt: "2026-12-15T10:00:00.000Z",
    ...metadata,
  });
}

async function refreshIntegrityHash(securePackage) {
  const nonce = Buffer.from(securePackage.encryption.nonce, "base64");
  const ciphertext = Buffer.from(
    securePackage.encryption.ciphertext,
    "base64"
  );
  const tag = Buffer.from(securePackage.encryption.tag, "base64");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    Buffer.concat([nonce, ciphertext, tag])
  );
  securePackage.integrity.ciphertextSha256 = Buffer.from(digest).toString(
    "base64"
  );
}

function decryptWith(recipient, securePackage, expected = expectedRecipient) {
  return decryptSecureDocumentPackage({
    securePackage,
    recipientKey: recipient.recipientKey,
    expectedRecipient: expected,
  });
}

describe("Secure document AES-GCM and HPKE package", () => {
  it("encrypts and decrypts with P-256 HPKE and AES-256-GCM", async () => {
    const recipient = await createRecipient();
    const securePackage = await encryptFor(recipient);
    const decrypted = await decryptWith(recipient, securePackage);

    assert.deepEqual(decrypted, pdfBytes);
    assert.equal(securePackage.version, 1);
    assert.equal(securePackage.encryption.algorithm, "AES-256-GCM");
    assert.equal(securePackage.keyEnvelope.mode, "base");
    assert.equal(securePackage.keyEnvelope.kem, "DHKEM(P-256,HKDF-SHA256)");
    assert.equal(securePackage.keyEnvelope.aead, "AES-256-GCM");
  });

  it("uses fresh nonces and HPKE encapsulations for repeated encryption", async () => {
    const recipient = await createRecipient();
    const first = await encryptFor(recipient);
    const second = await encryptFor(recipient);

    assert.notEqual(first.encryption.nonce, second.encryption.nonce);
    assert.notEqual(first.keyEnvelope.enc, second.keyEnvelope.enc);
    assert.notEqual(first.keyEnvelope.ciphertext, second.keyEnvelope.ciphertext);
  });

  it("rejects a wrong recipient private key and mismatched recipient identity", async () => {
    const recipient = await createRecipient();
    const otherRecipient = await createRecipient();
    const securePackage = await encryptFor(recipient);
    const encryptedForOtherPublicKey = await encryptFor(otherRecipient);

    await assert.rejects(() => decryptWith(otherRecipient, securePackage));
    await assert.rejects(() =>
      decryptWith(recipient, encryptedForOtherPublicKey)
    );
    await assert.rejects(() =>
      decryptWith(recipient, securePackage, {
        ...expectedRecipient,
        keyId: "another-key",
      })
    );
    await assert.rejects(() =>
      decryptWith(recipient, securePackage, {
        ...expectedRecipient,
        deviceId: "another-device",
      })
    );
    await assert.rejects(() =>
      decryptWith(recipient, { ...securePackage, employeeId: "other-employee" })
    );
    await assert.rejects(() =>
      decryptWith(recipient, {
        ...securePackage,
        fileName: "another-document.pdf",
      })
    );
  });

  it("rejects tampered ciphertext and authentication tag after the transport hash is recomputed", async () => {
    const recipient = await createRecipient();
    const securePackage = await encryptFor(recipient);
    const tamperedCiphertext = structuredClone(securePackage);
    const ciphertext = Buffer.from(
      tamperedCiphertext.encryption.ciphertext,
      "base64"
    );
    ciphertext[0] ^= 0x01;
    tamperedCiphertext.encryption.ciphertext = ciphertext.toString("base64");
    await refreshIntegrityHash(tamperedCiphertext);
    await assert.rejects(() => decryptWith(recipient, tamperedCiphertext));

    const tamperedTag = structuredClone(securePackage);
    const tag = Buffer.from(tamperedTag.encryption.tag, "base64");
    tag[0] ^= 0x01;
    tamperedTag.encryption.tag = tag.toString("base64");
    await refreshIntegrityHash(tamperedTag);
    await assert.rejects(() => decryptWith(recipient, tamperedTag));
  });

  it("rejects invalid nonce, encapsulated key, and unsupported protocol version", async () => {
    const recipient = await createRecipient();
    const securePackage = await encryptFor(recipient);

    await assert.rejects(() =>
      decryptWith(recipient, {
        ...securePackage,
        encryption: { ...securePackage.encryption, nonce: "AQ==" },
      }),
      /parameters are invalid/
    );
    await assert.rejects(() =>
      decryptWith(recipient, {
        ...securePackage,
        keyEnvelope: { ...securePackage.keyEnvelope, enc: "AQ==" },
      }),
      /parameters are invalid/
    );
    const invalidEncapsulation = structuredClone(securePackage);
    const enc = Buffer.from(invalidEncapsulation.keyEnvelope.enc, "base64");
    enc[enc.length - 1] ^= 0x01;
    invalidEncapsulation.keyEnvelope.enc = enc.toString("base64");
    await assert.rejects(() =>
      decryptWith(recipient, invalidEncapsulation)
    );
    await assert.rejects(() =>
      decryptWith(recipient, { ...securePackage, protocolVersion: 2 }),
      /Unsupported secure document protocol version/
    );
  });

  it("rejects malformed or unsupported recipient public keys", async () => {
    await assert.rejects(() =>
      encryptSecureDocumentPackage({
        pdfBytes,
        recipientPublicKeyPem: "not a public key",
        documentId: "doc-123",
        ...expectedRecipient,
        fileName: "employee-document.pdf",
      })
    );
  });
});
