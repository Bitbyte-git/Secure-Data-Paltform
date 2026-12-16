import { AFRelationship, PDFDocument, StandardFonts } from "pdf-lib";

const PACKAGE_ATTACHMENT_NAME = "secure-document-package.json";
const MAX_CONTAINER_BYTES = 100_000_000;
const encoder = new TextEncoder();

export async function createEmployeeProfilePdfCarrier(securePackage) {
  const packageJson = JSON.stringify(securePackage);
  if (!packageJson) {
    throw new Error("Employee profile package must be JSON serializable");
  }

  const packageBytes = encoder.encode(packageJson);
  if (packageBytes.length > MAX_CONTAINER_BYTES) {
    throw new Error("Employee profile package exceeds the PDF size limit");
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle("Encrypted employee profile package");
  pdf.setSubject("Open with the Secure Data Platform Viewer");
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText("Encrypted employee profile package", {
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
    description: "Encrypted employee profile package",
    afRelationship: AFRelationship.EncryptedPayload,
  });

  const containerBytes = Buffer.from(await pdf.save());
  if (containerBytes.length > MAX_CONTAINER_BYTES) {
    throw new Error("Generated PDF container exceeds the PDF size limit");
  }
  return containerBytes;
}
