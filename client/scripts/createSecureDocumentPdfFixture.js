import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { encryptSecureDocumentPackage } from "../src/services/secureDocumentCrypto.js";
import { createSecureDocumentPdfContainer } from "../src/services/secureDocumentPdfContainer.js";

const outputDirectory = process.argv[2];
if (!outputDirectory) {
  throw new Error(
    "Usage: node scripts/createSecureDocumentPdfFixture.js <new-output-directory>"
  );
}

const expectedRecipient = {
  employeeId: "poc-employee",
  deviceId: "poc-device",
  keyId: "poc-key",
  keyVersion: 1,
};
const recipientKeyPair = await crypto.subtle.generateKey(
  { name: "ECDH", namedCurve: "P-256" },
  true,
  ["deriveBits"]
);
const spki = new Uint8Array(
  await crypto.subtle.exportKey("spki", recipientKeyPair.publicKey)
);
const publicKeyBase64 = Buffer.from(spki).toString("base64");
const publicKeyPem = `-----BEGIN PUBLIC KEY-----\n${publicKeyBase64.match(/.{1,64}/gu).join("\n")}\n-----END PUBLIC KEY-----\n`;
const sourcePdfBytes = new TextEncoder().encode(
  "%PDF-1.7\n% Synthetic secure-document transport test fixture.\n%%EOF\n"
);
const securePackage = await encryptSecureDocumentPackage({
  pdfBytes: sourcePdfBytes,
  recipientPublicKeyPem: publicKeyPem,
  documentId: "poc-document",
  employeeId: expectedRecipient.employeeId,
  recipientDeviceId: expectedRecipient.deviceId,
  recipientKeyId: expectedRecipient.keyId,
  recipientKeyVersion: expectedRecipient.keyVersion,
  fileName: "synthetic-fixture.pdf",
  createdAt: new Date().toISOString(),
});
const pdfContainer = await createSecureDocumentPdfContainer({
  securePackage,
  expectedRecipient,
});
const packageBytes = new TextEncoder().encode(JSON.stringify(securePackage));
const absoluteOutputDirectory = resolve(outputDirectory);

await mkdir(absoluteOutputDirectory);
await writeFile(
  resolve(absoluteOutputDirectory, "secure-document-container.pdf"),
  pdfContainer,
  { flag: "wx" }
);
await writeFile(
  resolve(absoluteOutputDirectory, "expected-package.json"),
  packageBytes,
  { flag: "wx" }
);

console.log(`Created PDF fixture: ${absoluteOutputDirectory}`);
