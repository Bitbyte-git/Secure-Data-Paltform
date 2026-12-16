import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decryptEmployeeProfilePackage } from "../../client/src/services/secureDocumentCrypto.js";
import { encryptWithAesGcm, generateDek } from "../src/services/encryption/aesGcmService.js";
import { LocalKeyProvider } from "../src/services/key-management/localKeyProvider.js";
import { createEmployeeProfilePdfCarrier } from "../src/services/employees/employeeProfileCarrierService.js";
import { createEmployeeProfilePackageV2 } from "../src/services/employees/employeeProfilePackageService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";

const employeeId = "507f1f77bcf86cd799439011";
const expectedRecipient = {
  employeeId,
  deviceId: "poc-device",
  keyId: "poc-key",
  keyVersion: 1,
};
const employeeProfile = {
  Employee_ID: "EMP-POC-001",
  Full_Name: "Synthetic Test Employee",
  Work_Email: "employee@example.test",
  Phone_Number: "+15551234567",
  Department: "Testing",
  Designation: "Test Engineer",
  Date_of_Joining: "2025-01-01",
};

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
    publicKeyPem: toPem(spki),
    recipientKey: { privateKey, publicKey: generated.publicKey },
  };
}

async function createEncryptedEmployee(keyProvider) {
  const employeeIdHash = computeLookupHash(employeeProfile.Employee_ID);
  const aadContext = `employee:${employeeIdHash}`;
  const dataDek = generateDek();
  const encrypted = encryptWithAesGcm(
    JSON.stringify(employeeProfile),
    dataDek,
    aadContext
  );
  const wrapped = await keyProvider.wrapDek(dataDek, { aadContext });
  dataDek.fill(0);

  return {
    _id: employeeId,
    employeeIdHash,
    employmentStatus: "active",
    encryptedData: {
      ...encrypted,
      keyId: wrapped.keyId,
      keyVersion: wrapped.keyVersion,
      wrappedDek: wrapped.wrappedDek,
      aadContext,
    },
  };
}

describe("Employee profile package v2", () => {
  it("rewraps the existing employee DEK and decrypts with the client implementation", async () => {
    const keyProvider = new LocalKeyProvider("11".repeat(32), "poc-kek");
    const employee = await createEncryptedEmployee(keyProvider);
    const recipient = await createRecipient();
    const packageV2 = await createEmployeeProfilePackageV2({
      employee,
      recipient: {
        ...expectedRecipient,
        publicKeyPem: recipient.publicKeyPem,
      },
      documentId: "poc-document",
      createdAt: "2026-12-15T10:00:00.000Z",
      kmsProvider: keyProvider,
    });

    const decrypted = await decryptEmployeeProfilePackage({
      securePackage: packageV2,
      recipientKey: recipient.recipientKey,
      expectedRecipient,
    });

    assert.deepEqual(decrypted, employeeProfile);
    assert.equal(packageV2.version, 2);
    assert.equal(packageV2.payloadType, "employee-profile-json");
    assert.equal(packageV2.keyEnvelope.kem, "DHKEM(P-256,HKDF-SHA256)");
    assert.equal(
      Object.hasOwn(packageV2.encryption, "wrappedDek"),
      false
    );
    assert.equal(JSON.stringify(packageV2).includes("Synthetic Test Employee"), false);

    const carrier = await createEmployeeProfilePdfCarrier(packageV2);
    assert.equal(carrier.subarray(0, 5).toString(), "%PDF-");
    assert.equal(carrier.includes(Buffer.from("Synthetic Test Employee")), false);
  });

  it("rejects recipient mismatch, revoked employee records, and modified payloads", async () => {
    const keyProvider = new LocalKeyProvider("22".repeat(32), "poc-kek-2");
    const employee = await createEncryptedEmployee(keyProvider);
    const recipient = await createRecipient();
    const packageV2 = await createEmployeeProfilePackageV2({
      employee,
      recipient: {
        ...expectedRecipient,
        publicKeyPem: recipient.publicKeyPem,
      },
      documentId: "poc-document",
      createdAt: "2026-12-15T10:00:00.000Z",
      kmsProvider: keyProvider,
    });

    await assert.rejects(() =>
      decryptEmployeeProfilePackage({
        securePackage: packageV2,
        recipientKey: recipient.recipientKey,
        expectedRecipient: { ...expectedRecipient, keyId: "other-key" },
      }),
    );

    const tampered = structuredClone(packageV2);
    tampered.encryption.ciphertext = Buffer.from(
      tampered.encryption.ciphertext,
      "base64"
    )
      .map((byte, index) => (index === 0 ? byte ^ 1 : byte))
      .toString("base64");
    await assert.rejects(() =>
      decryptEmployeeProfilePackage({
        securePackage: tampered,
        recipientKey: recipient.recipientKey,
        expectedRecipient,
      }),
      /integrity check failed/
    );

    await assert.rejects(() =>
      createEmployeeProfilePackageV2({
        employee: { ...employee, employmentStatus: "archived" },
        recipient: {
          ...expectedRecipient,
          publicKeyPem: recipient.publicKeyPem,
        },
        documentId: "poc-document",
        kmsProvider: keyProvider,
      }),
      /active employee/
    );
  });
});
