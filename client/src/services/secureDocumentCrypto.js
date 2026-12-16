import {
  Aes256Gcm,
  CipherSuite,
  DhkemP256HkdfSha256,
  HkdfSha256,
} from "@hpke/core";

const PACKAGE_VERSION = 1;
const PROTOCOL_VERSION = 1;
const PROFILE_PACKAGE_VERSION = 2;
const PROFILE_PROTOCOL_VERSION = 2;
const AES_NONCE_BYTES = 12;
const AES_TAG_BYTES = 16;
const AES_KEY_BYTES = 32;
const HPKE_ENCAP_BYTES = 65;
const HPKE_KEY_CIPHERTEXT_BYTES = AES_KEY_BYTES + AES_TAG_BYTES;
const encoder = new TextEncoder();
const PEM_PATTERN =
  /^-----BEGIN PUBLIC KEY-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END PUBLIC KEY-----\r?\n?$/u;

function getCrypto() {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto is required for secure document encryption");
  }
  return globalThis.crypto;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize)
    );
  }
  return btoa(binary);
}

function base64ToBytes(value, field) {
  if (
    typeof value !== "string" ||
    !value ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      value
    )
  ) {
    throw new Error(`${field} must be canonical base64`);
  }
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (character) =>
    character.charCodeAt(0)
  );
  if (bytesToBase64(bytes) !== value) {
    throw new Error(`${field} must be canonical base64`);
  }
  return bytes;
}

function concatBytes(...arrays) {
  const length = arrays.reduce((sum, array) => sum + array.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }
  return result;
}

function requireIdentifier(value, field) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 128 ||
    [...value].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
    })
  ) {
    throw new Error(`${field} is invalid`);
  }
  return value;
}

function createMetadata({
  documentId,
  employeeId,
  recipientDeviceId,
  recipientKeyId,
  recipientKeyVersion,
  fileName,
  contentType,
  createdAt,
}) {
  const safeFileName = requireIdentifier(fileName, "fileName");
  if (
    !safeFileName.toLowerCase().endsWith(".pdf") ||
    /[\\/]/u.test(safeFileName)
  ) {
    throw new Error("fileName must be a plain .pdf filename");
  }
  if (contentType !== "application/pdf") {
    throw new Error("contentType must be application/pdf");
  }
  if (!Number.isSafeInteger(recipientKeyVersion) || recipientKeyVersion < 1) {
    throw new Error("recipientKeyVersion is invalid");
  }
  if (
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt))
  ) {
    throw new Error("createdAt must be a valid timestamp");
  }

  return {
    protocolVersion: PROTOCOL_VERSION,
    documentId: requireIdentifier(documentId, "documentId"),
    employeeId: requireIdentifier(employeeId, "employeeId"),
    recipientDeviceId: requireIdentifier(
      recipientDeviceId,
      "recipientDeviceId"
    ),
    recipientKeyId: requireIdentifier(recipientKeyId, "recipientKeyId"),
    recipientKeyVersion,
    fileName: safeFileName,
    contentType,
    createdAt,
  };
}

function createEmployeeProfileMetadata({
  documentId,
  employeeId,
  recipientDeviceId,
  recipientKeyId,
  recipientKeyVersion,
  fileName,
  createdAt,
  payloadAadContext,
}) {
  const metadata = createMetadata({
    documentId,
    employeeId,
    recipientDeviceId,
    recipientKeyId,
    recipientKeyVersion,
    fileName,
    contentType: "application/pdf",
    createdAt,
  });
  return {
    protocolVersion: PROFILE_PROTOCOL_VERSION,
    documentId: metadata.documentId,
    employeeId: metadata.employeeId,
    recipientDeviceId: metadata.recipientDeviceId,
    recipientKeyId: metadata.recipientKeyId,
    recipientKeyVersion: metadata.recipientKeyVersion,
    fileName: metadata.fileName,
    contentType: metadata.contentType,
    createdAt: metadata.createdAt,
    payloadType: "employee-profile-json",
    payloadContentType: "application/json",
    payloadAadContext: requireIdentifier(
      payloadAadContext,
      "payloadAadContext"
    ),
  };
}

function encodePemToDer(publicKeyPem) {
  if (typeof publicKeyPem !== "string" || publicKeyPem.length > 2048) {
    throw new Error("Recipient public key must be P-256 SPKI PEM");
  }
  const match = PEM_PATTERN.exec(publicKeyPem);
  if (!match) {
    throw new Error("Recipient public key must be P-256 SPKI PEM");
  }
  const encoded = match[1].replace(/[\r\n]/gu, "");
  const der = base64ToBytes(encoded, "publicKeyPem");
  return der;
}

async function importRecipientPublicKey(publicKeyPem) {
  const der = encodePemToDer(publicKeyPem);
  return getCrypto().subtle.importKey(
    "spki",
    der,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
}

function createSuite() {
  return new CipherSuite({
    kem: new DhkemP256HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });
}

async function createContextBytes(metadata) {
  const aad = encoder.encode(JSON.stringify(metadata));
  const info = new Uint8Array(
    await getCrypto().subtle.digest("SHA-256", aad)
  );
  return { aad, info };
}

async function ciphertextDigest(nonce, ciphertext, tag) {
  const bytes = concatBytes(nonce, ciphertext, tag);
  return new Uint8Array(await getCrypto().subtle.digest("SHA-256", bytes));
}

async function assertCiphertextIntegrity({
  nonce,
  ciphertext,
  tag,
  expectedHash,
}) {
  const actualHash = await ciphertextDigest(nonce, ciphertext, tag);
  if (
    actualHash.length !== expectedHash.length ||
    !actualHash.every((byte, index) => byte === expectedHash[index])
  ) {
    throw new Error("Secure document integrity check failed");
  }
}

function assertPdfBytes(pdfBytes) {
  if (
    !(pdfBytes instanceof Uint8Array) ||
    pdfBytes.length < 5 ||
    new TextDecoder().decode(pdfBytes.subarray(0, 5)) !== "%PDF-"
  ) {
    throw new Error("Document plaintext must be a PDF byte array");
  }
}

function validatePackage(securePackage, expectedRecipient) {
  if (
    !securePackage ||
    securePackage.version !== PACKAGE_VERSION ||
    securePackage.protocolVersion !== PROTOCOL_VERSION
  ) {
    throw new Error("Unsupported secure document protocol version");
  }
  if (
    !securePackage.encryption ||
    securePackage.encryption.algorithm !== "AES-256-GCM" ||
    !securePackage.keyEnvelope ||
    securePackage.keyEnvelope.algorithm !== "HPKE" ||
    securePackage.keyEnvelope.mode !== "base" ||
    securePackage.keyEnvelope.kem !== "DHKEM(P-256,HKDF-SHA256)" ||
    securePackage.keyEnvelope.kdf !== "HKDF-SHA256" ||
    securePackage.keyEnvelope.aead !== "AES-256-GCM"
  ) {
    throw new Error("Unsupported secure document cryptographic suite");
  }

  const metadata = createMetadata(securePackage);
  if (
    !expectedRecipient ||
    metadata.employeeId !== expectedRecipient.employeeId ||
    metadata.recipientDeviceId !== expectedRecipient.deviceId ||
    metadata.recipientKeyId !== expectedRecipient.keyId ||
    metadata.recipientKeyVersion !== expectedRecipient.keyVersion
  ) {
    throw new Error("Secure document recipient identity does not match");
  }

  const nonce = base64ToBytes(securePackage.encryption.nonce, "nonce");
  const ciphertext = base64ToBytes(
    securePackage.encryption.ciphertext,
    "ciphertext"
  );
  const tag = base64ToBytes(securePackage.encryption.tag, "tag");
  const enc = base64ToBytes(securePackage.keyEnvelope.enc, "enc");
  const keyCiphertext = base64ToBytes(
    securePackage.keyEnvelope.ciphertext,
    "keyEnvelope.ciphertext"
  );
  const expectedHash = base64ToBytes(
    securePackage.integrity?.ciphertextSha256,
    "integrity.ciphertextSha256"
  );

  if (
    nonce.length !== AES_NONCE_BYTES ||
    tag.length !== AES_TAG_BYTES ||
    ciphertext.length === 0 ||
    enc.length !== HPKE_ENCAP_BYTES ||
    keyCiphertext.length !== HPKE_KEY_CIPHERTEXT_BYTES ||
    securePackage.integrity?.algorithm !== "SHA-256" ||
    expectedHash.length !== 32
  ) {
    throw new Error("Secure document cryptographic parameters are invalid");
  }
  return { metadata, nonce, ciphertext, tag, enc, keyCiphertext, expectedHash };
}

function validateEmployeeProfilePackageV2(securePackage, expectedRecipient) {
  if (
    !securePackage ||
    securePackage.version !== PROFILE_PACKAGE_VERSION ||
    securePackage.protocolVersion !== PROFILE_PROTOCOL_VERSION ||
    securePackage.payloadType !== "employee-profile-json" ||
    securePackage.payloadContentType !== "application/json"
  ) {
    throw new Error("Unsupported employee profile package version or type");
  }
  if (
    !securePackage.encryption ||
    securePackage.encryption.algorithm !== "AES-256-GCM" ||
    !securePackage.keyEnvelope ||
    securePackage.keyEnvelope.algorithm !== "HPKE" ||
    securePackage.keyEnvelope.mode !== "base" ||
    securePackage.keyEnvelope.kem !== "DHKEM(P-256,HKDF-SHA256)" ||
    securePackage.keyEnvelope.kdf !== "HKDF-SHA256" ||
    securePackage.keyEnvelope.aead !== "AES-256-GCM"
  ) {
    throw new Error("Unsupported employee profile cryptographic suite");
  }

  const metadata = createEmployeeProfileMetadata(securePackage);
  if (
    !expectedRecipient ||
    metadata.employeeId !== expectedRecipient.employeeId ||
    metadata.recipientDeviceId !== expectedRecipient.deviceId ||
    metadata.recipientKeyId !== expectedRecipient.keyId ||
    metadata.recipientKeyVersion !== expectedRecipient.keyVersion
  ) {
    throw new Error("Employee profile package recipient identity does not match");
  }

  const nonce = base64ToBytes(securePackage.encryption.nonce, "nonce");
  const ciphertext = base64ToBytes(
    securePackage.encryption.ciphertext,
    "ciphertext"
  );
  const tag = base64ToBytes(securePackage.encryption.tag, "tag");
  const enc = base64ToBytes(securePackage.keyEnvelope.enc, "enc");
  const keyCiphertext = base64ToBytes(
    securePackage.keyEnvelope.ciphertext,
    "keyEnvelope.ciphertext"
  );
  const expectedHash = base64ToBytes(
    securePackage.integrity?.ciphertextSha256,
    "integrity.ciphertextSha256"
  );
  const payloadAadContext = requireIdentifier(
    securePackage.encryption.aadContext,
    "encryption.aadContext"
  );

  if (
    securePackage.encryption.algorithm !== "AES-256-GCM" ||
    payloadAadContext !== metadata.payloadAadContext ||
    nonce.length !== AES_NONCE_BYTES ||
    tag.length !== AES_TAG_BYTES ||
    ciphertext.length === 0 ||
    enc.length !== HPKE_ENCAP_BYTES ||
    keyCiphertext.length !== HPKE_KEY_CIPHERTEXT_BYTES ||
    securePackage.integrity?.algorithm !== "SHA-256" ||
    expectedHash.length !== 32
  ) {
    throw new Error("Employee profile package cryptographic parameters are invalid");
  }
  return { metadata, nonce, ciphertext, tag, enc, keyCiphertext, expectedHash };
}

export async function assertValidSecureDocumentPackage({
  securePackage,
  expectedRecipient,
}) {
  const validated =
    securePackage?.version === PROFILE_PACKAGE_VERSION
      ? validateEmployeeProfilePackageV2(securePackage, expectedRecipient)
      : validatePackage(securePackage, expectedRecipient);
  await assertCiphertextIntegrity(validated);
}

export async function encryptSecureDocumentPackage({
  pdfBytes,
  recipientPublicKeyPem,
  documentId,
  employeeId,
  recipientDeviceId,
  recipientKeyId,
  recipientKeyVersion,
  fileName,
  createdAt = new Date().toISOString(),
}) {
  assertPdfBytes(pdfBytes);
  const metadata = createMetadata({
    documentId,
    employeeId,
    recipientDeviceId,
    recipientKeyId,
    recipientKeyVersion,
    fileName,
    contentType: "application/pdf",
    createdAt,
  });
  const { aad, info } = await createContextBytes(metadata);
  const crypto = getCrypto();
  const documentKey = crypto.getRandomValues(new Uint8Array(AES_KEY_BYTES));
  const nonce = crypto.getRandomValues(new Uint8Array(AES_NONCE_BYTES));

  try {
    const aesKey = await crypto.subtle.importKey(
      "raw",
      documentKey,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );
    const encryptedPdf = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: nonce,
          additionalData: aad,
          tagLength: AES_TAG_BYTES * 8,
        },
        aesKey,
        pdfBytes
      )
    );
    const ciphertext = encryptedPdf.subarray(
      0,
      encryptedPdf.length - AES_TAG_BYTES
    );
    const tag = encryptedPdf.subarray(encryptedPdf.length - AES_TAG_BYTES);
    const recipientPublicKey = await importRecipientPublicKey(
      recipientPublicKeyPem
    );
    const sender = await createSuite().createSenderContext({
      recipientPublicKey,
      info,
    });
    const keyCiphertext = new Uint8Array(
      await sender.seal(documentKey, aad)
    );
    const digest = await ciphertextDigest(nonce, ciphertext, tag);

    return {
      version: PACKAGE_VERSION,
      ...metadata,
      encryption: {
        algorithm: "AES-256-GCM",
        nonce: bytesToBase64(nonce),
        ciphertext: bytesToBase64(ciphertext),
        tag: bytesToBase64(tag),
      },
      keyEnvelope: {
        algorithm: "HPKE",
        mode: "base",
        kem: "DHKEM(P-256,HKDF-SHA256)",
        kdf: "HKDF-SHA256",
        aead: "AES-256-GCM",
        enc: bytesToBase64(new Uint8Array(sender.enc)),
        ciphertext: bytesToBase64(keyCiphertext),
      },
      integrity: {
        algorithm: "SHA-256",
        ciphertextSha256: bytesToBase64(digest),
      },
    };
  } finally {
    documentKey.fill(0);
  }
}

export async function decryptSecureDocumentPackage({
  securePackage,
  recipientKey,
  expectedRecipient,
}) {
  const {
    metadata,
    nonce,
    ciphertext,
    tag,
    enc,
    keyCiphertext,
    expectedHash,
  } = validatePackage(securePackage, expectedRecipient);
  await assertCiphertextIntegrity({
    nonce,
    ciphertext,
    tag,
    expectedHash,
  });

  const { aad, info } = await createContextBytes(metadata);
  const recipient = await createSuite().createRecipientContext({
    recipientKey,
    enc,
    info,
  });
  const documentKey = new Uint8Array(
    await recipient.open(keyCiphertext, aad)
  );
  if (documentKey.length !== AES_KEY_BYTES) {
    documentKey.fill(0);
    throw new Error("Recovered document key has an invalid length");
  }

  try {
    const aesKey = await getCrypto().subtle.importKey(
      "raw",
      documentKey,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    return new Uint8Array(
      await getCrypto().subtle.decrypt(
        {
          name: "AES-GCM",
          iv: nonce,
          additionalData: aad,
          tagLength: AES_TAG_BYTES * 8,
        },
        aesKey,
        concatBytes(ciphertext, tag)
      )
    );
  } finally {
    documentKey.fill(0);
  }
}

export async function decryptEmployeeProfilePackage({
  securePackage,
  recipientKey,
  expectedRecipient,
}) {
  const {
    metadata,
    nonce,
    ciphertext,
    tag,
    enc,
    keyCiphertext,
    expectedHash,
  } = validateEmployeeProfilePackageV2(securePackage, expectedRecipient);
  await assertCiphertextIntegrity({
    nonce,
    ciphertext,
    tag,
    expectedHash,
  });

  const { aad, info } = await createContextBytes(metadata);
  const recipient = await createSuite().createRecipientContext({
    recipientKey,
    enc,
    info,
  });
  const dataDek = new Uint8Array(await recipient.open(keyCiphertext, aad));
  if (dataDek.length !== AES_KEY_BYTES) {
    dataDek.fill(0);
    throw new Error("Recovered employee data key has an invalid length");
  }

  try {
    const aesKey = await getCrypto().subtle.importKey(
      "raw",
      dataDek,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const plaintext = new Uint8Array(
      await getCrypto().subtle.decrypt(
        {
          name: "AES-GCM",
          iv: nonce,
          additionalData: encoder.encode(metadata.payloadAadContext),
          tagLength: AES_TAG_BYTES * 8,
        },
        aesKey,
        concatBytes(ciphertext, tag)
      )
    );
    try {
      return JSON.parse(new TextDecoder().decode(plaintext));
    } finally {
      plaintext.fill(0);
    }
  } finally {
    dataDek.fill(0);
  }
}
