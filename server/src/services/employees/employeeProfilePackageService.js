import {
  Aes256Gcm,
  CipherSuite,
  DhkemP256HkdfSha256,
  HkdfSha256,
} from "@hpke/core";
import { getKmsProvider } from "../key-management/kmsProviderFactory.js";
import { validateEmployeePublicKey } from "../devices/publicKeyValidationService.js";

const PROFILE_PACKAGE_VERSION = 2;
const PROFILE_PROTOCOL_VERSION = 2;
const AES_KEY_BYTES = 32;
const AES_NONCE_BYTES = 12;
const AES_TAG_BYTES = 16;
const HPKE_ENCAP_BYTES = 65;
const encoder = new TextEncoder();

function decodeCanonicalBase64(value, field) {
  if (
    typeof value !== "string" ||
    !value ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      value
    )
  ) {
    throw new Error(`${field} must be canonical base64`);
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) {
    throw new Error(`${field} must be canonical base64`);
  }
  return decoded;
}

function decodePublicKeySpki(publicKeyPem) {
  const encoded = publicKeyPem
    .replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "")
    .replace(/[\r\n]/gu, "");
  return decodeCanonicalBase64(encoded, "recipientPublicKey");
}

function createMetadata({
  documentId,
  employeeId,
  recipient,
  fileName,
  createdAt,
  aadContext,
}) {
  if (
    typeof documentId !== "string" ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(documentId) ||
    typeof employeeId !== "string" ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(employeeId)
  ) {
    throw new Error("Document or employee identifier is invalid");
  }
  if (
    typeof fileName !== "string" ||
    !fileName.toLowerCase().endsWith(".pdf") ||
    /[\\/]/u.test(fileName)
  ) {
    throw new Error("fileName must be a plain .pdf filename");
  }
  if (
    !Number.isSafeInteger(recipient.keyVersion) ||
    recipient.keyVersion < 1 ||
    typeof recipient.deviceId !== "string" ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(recipient.deviceId) ||
    typeof recipient.keyId !== "string" ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(recipient.keyId) ||
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt)) ||
    typeof aadContext !== "string" ||
    !aadContext
  ) {
    throw new Error("Employee profile package metadata is invalid");
  }

  return {
    protocolVersion: PROFILE_PROTOCOL_VERSION,
    documentId,
    employeeId,
    recipientDeviceId: recipient.deviceId,
    recipientKeyId: recipient.keyId,
    recipientKeyVersion: recipient.keyVersion,
    fileName,
    contentType: "application/pdf",
    createdAt,
    payloadType: "employee-profile-json",
    payloadContentType: "application/json",
    payloadAadContext: aadContext,
  };
}

function createSuite() {
  return new CipherSuite({
    kem: new DhkemP256HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });
}

export async function createEmployeeProfilePackageV2({
  employee,
  recipient,
  documentId,
  fileName = "employee-profile.pdf",
  createdAt = new Date().toISOString(),
  kmsProvider = getKmsProvider(),
}) {
  if (
    !employee?._id ||
    employee.employmentStatus !== "active" ||
    String(employee._id) !== String(recipient?.employeeId)
  ) {
    throw new Error("An active employee and their registered device are required");
  }

  const encryptedData = employee.encryptedData;
  const expectedAadContext = `employee:${employee.employeeIdHash}`;
  if (
    !encryptedData ||
    encryptedData.algorithm !== "aes-256-gcm" ||
    encryptedData.aadContext !== expectedAadContext ||
    typeof encryptedData.keyId !== "string" ||
    typeof encryptedData.wrappedDek !== "string"
  ) {
    throw new Error("Employee encrypted data metadata is invalid");
  }

  const nonce = decodeCanonicalBase64(encryptedData.nonce, "nonce");
  const ciphertext = decodeCanonicalBase64(
    encryptedData.ciphertext,
    "ciphertext"
  );
  const tag = decodeCanonicalBase64(encryptedData.authTag, "authTag");
  if (
    nonce.length !== AES_NONCE_BYTES ||
    ciphertext.length === 0 ||
    tag.length !== AES_TAG_BYTES
  ) {
    throw new Error("Employee encrypted data parameters are invalid");
  }

  const publicKey = validateEmployeePublicKey(recipient.publicKeyPem);
  const recipientKey = await globalThis.crypto.subtle.importKey(
    "spki",
    decodePublicKeySpki(publicKey.publicKeyPem),
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
  const metadata = createMetadata({
    documentId,
    employeeId: String(employee._id),
    recipient,
    fileName,
    createdAt,
    aadContext: encryptedData.aadContext,
  });
  const aad = encoder.encode(JSON.stringify(metadata));
  const info = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", aad)
  );

  let dataDek;
  try {
    dataDek = await kmsProvider.unwrapDek(
      encryptedData.wrappedDek,
      encryptedData.keyId,
      { aadContext: encryptedData.aadContext }
    );
    if (!Buffer.isBuffer(dataDek) || dataDek.length !== AES_KEY_BYTES) {
      throw new Error("Unwrapped employee data key has an invalid length");
    }

    const sender = await createSuite().createSenderContext({
      recipientPublicKey: recipientKey,
      info,
    });
    const wrappedDek = new Uint8Array(await sender.seal(dataDek, aad));
    const digestInput = Buffer.concat([nonce, ciphertext, tag]);
    const digest = new Uint8Array(
      await globalThis.crypto.subtle.digest("SHA-256", digestInput)
    );

    return {
      version: PROFILE_PACKAGE_VERSION,
      ...metadata,
      encryption: {
        algorithm: "AES-256-GCM",
        nonce: encryptedData.nonce,
        ciphertext: encryptedData.ciphertext,
        tag: encryptedData.authTag,
        aadContext: encryptedData.aadContext,
      },
      keyEnvelope: {
        algorithm: "HPKE",
        mode: "base",
        kem: "DHKEM(P-256,HKDF-SHA256)",
        kdf: "HKDF-SHA256",
        aead: "AES-256-GCM",
        enc: Buffer.from(sender.enc).toString("base64"),
        ciphertext: Buffer.from(wrappedDek).toString("base64"),
      },
      integrity: {
        algorithm: "SHA-256",
        ciphertextSha256: Buffer.from(digest).toString("base64"),
      },
    };
  } finally {
    if (Buffer.isBuffer(dataDek)) {
      dataDek.fill(0);
    }
  }
}
