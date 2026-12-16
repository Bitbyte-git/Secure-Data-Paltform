import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { describe, it } from "node:test";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
} from "pdf-lib";
import { encryptSecureDocumentPackage } from "../src/services/secureDocumentCrypto.js";
import { createSecureDocumentPdfContainer } from "../src/services/secureDocumentPdfContainer.js";

const expectedRecipient = {
  employeeId: "employee-123",
  deviceId: "device-123",
  keyId: "key-123",
  keyVersion: 1,
};
const pdfBytes = new TextEncoder().encode(
  "%PDF-1.7\nPrivate plaintext fixture that must not be transported."
);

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
  const spki = await crypto.subtle.exportKey("spki", generated.publicKey);
  const privateKeyBytes = await crypto.subtle.exportKey(
    "pkcs8",
    generated.privateKey
  );
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"]
  );
  return {
    publicKeyPem: toPem(spki),
    recipientKey: { privateKey, publicKey: generated.publicKey },
  };
}

async function extractPackageBytes(pdfBytes) {
  const pdf = await PDFDocument.load(pdfBytes);
  const names = pdf.catalog.lookup(PDFName.of("Names"), PDFDict);
  const embeddedFiles = names.lookup(PDFName.of("EmbeddedFiles"), PDFDict);
  const fileNames = embeddedFiles.lookup(PDFName.of("Names"), PDFArray);
  assert.equal(fileNames.size(), 2);
  assert.equal(
    fileNames.lookup(0, PDFHexString).decodeText(),
    "secure-document-package.json"
  );

  const fileSpec = pdf.context.lookup(fileNames.get(1), PDFDict);
  const embeddedFile = fileSpec
    .lookup(PDFName.of("EF"), PDFDict)
    .get(PDFName.of("F"));
  const fileStream = pdf.context.lookup(embeddedFile, PDFRawStream);
  return new Uint8Array(inflateSync(fileStream.contents));
}

describe("Secure document PDF transport container", () => {
  it("embeds only the validated encrypted package in a readable PDF", async () => {
    const recipient = await createRecipient();
    const securePackage = await encryptSecureDocumentPackage({
      pdfBytes,
      recipientPublicKeyPem: recipient.publicKeyPem,
      documentId: "doc-123",
      employeeId: expectedRecipient.employeeId,
      recipientDeviceId: expectedRecipient.deviceId,
      recipientKeyId: expectedRecipient.keyId,
      recipientKeyVersion: expectedRecipient.keyVersion,
      fileName: "employee-document.pdf",
      createdAt: "2026-12-15T10:00:00.000Z",
    });
    securePackage.privateNote = "must not be attached";
    securePackage.encryption.privateNote = "must not be attached";

    const container = await createSecureDocumentPdfContainer({
      securePackage,
      expectedRecipient,
    });
    const parsedPdf = await PDFDocument.load(container);
    const extractedPackage = await extractPackageBytes(container);
    const extractedJson = JSON.parse(
      new TextDecoder().decode(extractedPackage)
    );

    assert.equal(parsedPdf.getPageCount(), 1);
    assert.equal(extractedJson.privateNote, undefined);
    assert.equal(extractedJson.encryption.privateNote, undefined);
    delete securePackage.privateNote;
    delete securePackage.encryption.privateNote;
    assert.deepEqual(
      extractedPackage,
      new TextEncoder().encode(JSON.stringify(securePackage))
    );
    assert.equal(
      Buffer.from(container).includes(Buffer.from("Private plaintext fixture")),
      false
    );
    assert.equal(Buffer.from(container).subarray(0, 5).toString(), "%PDF-");
  });

  it("rejects a package with a mismatched recipient or invalid ciphertext hash", async () => {
    const recipient = await createRecipient();
    const securePackage = await encryptSecureDocumentPackage({
      pdfBytes,
      recipientPublicKeyPem: recipient.publicKeyPem,
      documentId: "doc-123",
      employeeId: expectedRecipient.employeeId,
      recipientDeviceId: expectedRecipient.deviceId,
      recipientKeyId: expectedRecipient.keyId,
      recipientKeyVersion: expectedRecipient.keyVersion,
      fileName: "employee-document.pdf",
      createdAt: "2026-12-15T10:00:00.000Z",
    });

    await assert.rejects(() =>
      createSecureDocumentPdfContainer({
        securePackage,
        expectedRecipient: { ...expectedRecipient, keyId: "another-key" },
      }),
      /recipient identity does not match/
    );

    const invalidHash = structuredClone(securePackage);
    invalidHash.integrity.ciphertextSha256 = Buffer.alloc(32).toString(
      "base64"
    );
    await assert.rejects(() =>
      createSecureDocumentPdfContainer({
        securePackage: invalidHash,
        expectedRecipient,
      }),
      /integrity check failed/
    );
  });
});
