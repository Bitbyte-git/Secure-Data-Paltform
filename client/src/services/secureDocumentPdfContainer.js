import { AFRelationship, PDFDocument, StandardFonts } from "pdf-lib";
import { assertValidSecureDocumentPackage } from "./secureDocumentCrypto.js";

const PACKAGE_ATTACHMENT_NAME = "secure-document-package.json";
const MAX_PDF_CONTAINER_BYTES = 100_000_000;
const encoder = new TextEncoder();

export async function createSecureDocumentPdfContainer({
  securePackage,
  expectedRecipient,
}) {
  const source =
    securePackage && typeof securePackage === "object" ? securePackage : {};
  const encryption =
    source.encryption && typeof source.encryption === "object"
      ? source.encryption
      : {};
  const keyEnvelope =
    source.keyEnvelope && typeof source.keyEnvelope === "object"
      ? source.keyEnvelope
      : {};
  const integrity =
    source.integrity && typeof source.integrity === "object"
      ? source.integrity
      : {};

  if (
    typeof encryption.ciphertext === "string" &&
    encryption.ciphertext.length > MAX_PDF_CONTAINER_BYTES
  ) {
    throw new Error("Secure document package exceeds the PDF size limit");
  }

  const packageJson = JSON.stringify({
    version: source.version,
    protocolVersion: source.protocolVersion,
    documentId: source.documentId,
    employeeId: source.employeeId,
    recipientDeviceId: source.recipientDeviceId,
    recipientKeyId: source.recipientKeyId,
    recipientKeyVersion: source.recipientKeyVersion,
    fileName: source.fileName,
    contentType: source.contentType,
    createdAt: source.createdAt,
    ...(source.version === 2
      ? {
          payloadType: source.payloadType,
          payloadContentType: source.payloadContentType,
          payloadAadContext: source.payloadAadContext,
        }
      : {}),
    encryption: {
      algorithm: encryption.algorithm,
      nonce: encryption.nonce,
      ciphertext: encryption.ciphertext,
      tag: encryption.tag,
      ...(source.version === 2 ? { aadContext: encryption.aadContext } : {}),
    },
    keyEnvelope: {
      algorithm: keyEnvelope.algorithm,
      mode: keyEnvelope.mode,
      kem: keyEnvelope.kem,
      kdf: keyEnvelope.kdf,
      aead: keyEnvelope.aead,
      enc: keyEnvelope.enc,
      ciphertext: keyEnvelope.ciphertext,
    },
    integrity: {
      algorithm: integrity.algorithm,
      ciphertextSha256: integrity.ciphertextSha256,
    },
  });
  if (typeof packageJson !== "string") {
    throw new Error("Secure document package must be JSON serializable");
  }
  const normalizedPackage = JSON.parse(packageJson);
  await assertValidSecureDocumentPackage({
    securePackage: normalizedPackage,
    expectedRecipient,
  });

  const packageBytes = encoder.encode(packageJson);
  if (packageBytes.length > MAX_PDF_CONTAINER_BYTES) {
    throw new Error("Secure document package exceeds the PDF size limit");
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle("Encrypted document package");
  pdf.setSubject("Open with the Secure Data Platform Viewer");
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText("Encrypted document package", {
    x: 50,
    y: 720,
    size: 18,
    font,
  });
  page.drawText("Open this PDF with the Secure Data Platform Viewer.", {
    x: 50,
    y: 690,
    size: 11,
    font,
  });
  await pdf.attach(packageBytes, PACKAGE_ATTACHMENT_NAME, {
    mimeType: "application/json",
    description: "Encrypted secure document package",
    afRelationship: AFRelationship.EncryptedPayload,
  });

  const containerBytes = await pdf.save();
  if (containerBytes.length > MAX_PDF_CONTAINER_BYTES) {
    throw new Error("Generated PDF container exceeds the PDF size limit");
  }
  return containerBytes;
}
