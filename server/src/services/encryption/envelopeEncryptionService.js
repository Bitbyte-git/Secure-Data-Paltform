import { getKmsProvider } from "../key-management/kmsProviderFactory.js";
import {
  decryptWithAesGcm,
  encryptWithAesGcm,
  generateDek,
} from "./aesGcmService.js";

export async function encryptCustomerPayload(
  payload,
  aadContext,
  providerOverride = null
) {
  const kmsProvider = getKmsProvider(providerOverride);
  let dek = null;

  try {
    const plaintext = JSON.stringify(payload);
    let wrappedDek;
    let keyId;
    let keyVersion;

    if (typeof kmsProvider.generateDataKey === "function") {
      const generated = await kmsProvider.generateDataKey({ aadContext });
      dek = generated.plaintextDek;
      wrappedDek = generated.wrappedDek;
      keyId = generated.keyId;
      keyVersion = generated.keyVersion;
    } else {
      dek = generateDek();
      const wrapped = await kmsProvider.wrapDek(dek, { aadContext });
      wrappedDek = wrapped.wrappedDek;
      keyId = wrapped.keyId;
      keyVersion = wrapped.keyVersion;
    }

    const encrypted = encryptWithAesGcm(plaintext, dek, aadContext);

    return {
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      authTag: encrypted.authTag,
      algorithm: encrypted.algorithm,
      keyId,
      keyVersion,
      wrappedDek,
      aadContext,
    };
  } finally {
    if (Buffer.isBuffer(dek)) {
      dek.fill(0);
    }
  }
}

export async function decryptCustomerPayload(
  encryptedRecord,
  providerOverride = null
) {
  const kmsProvider = getKmsProvider(providerOverride);
  let dek = null;

  try {
    dek = await kmsProvider.unwrapDek(
      encryptedRecord.wrappedDek,
      encryptedRecord.keyId,
      { aadContext: encryptedRecord.aadContext }
    );
    const plaintext = decryptWithAesGcm(
      {
        ciphertext: encryptedRecord.ciphertext,
        nonce: encryptedRecord.nonce,
        authTag: encryptedRecord.authTag,
        algorithm: encryptedRecord.algorithm,
      },
      dek,
      encryptedRecord.aadContext
    );
    return JSON.parse(plaintext);
  } finally {
    if (Buffer.isBuffer(dek)) {
      dek.fill(0);
    }
  }
}
