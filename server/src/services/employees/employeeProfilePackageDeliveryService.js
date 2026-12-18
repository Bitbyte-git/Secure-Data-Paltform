import crypto from "node:crypto";
import { ApplicationSettings } from "../../models/ApplicationSettings.js";
import { decryptCustomerPayload } from "../encryption/envelopeEncryptionService.js";
import {
  encryptPdfAes256Rev6,
  generateEmployeePdfBuffer,
  resolveEmployeePdfPassword,
} from "../pdf/pdfService.js";
import { createEmployeeProfilePdfCarrier } from "./employeeProfileCarrierService.js";
import { createEmployeeProfilePackageV2 } from "./employeeProfilePackageService.js";

const PROFILE_FILE_NAME = "employee-profile.pdf";

export async function createEmployeeProfilePackageCarrier(employee, recipient) {
  const documentId = crypto.randomUUID();
  const settings = await ApplicationSettings.findOne({ key: "global" }).lean();
  const mode = settings?.whatsappDeliveryMode || "hpke_carrier";

  if (mode === "password_pdf") {
    const policy = settings?.pdfPasswordPolicy || "undecided";
    if (policy === "undecided") {
      throw new Error(
        "PDF password policy is undecided. Configure it in Settings before generating PDFs."
      );
    }
    const employeeData = await decryptCustomerPayload(employee.encryptedData);
    const password = resolveEmployeePdfPassword(employeeData, policy);
    const rawPdf = await generateEmployeePdfBuffer(employeeData, {
      includeFinancial: true,
    });
    const encryptedPdf = await encryptPdfAes256Rev6(rawPdf, password);

    return {
      carrier: encryptedPdf,
      documentId,
      fileName: PROFILE_FILE_NAME,
    };
  }

  const securePackage = await createEmployeeProfilePackageV2({
    employee,
    recipient,
    documentId,
    fileName: PROFILE_FILE_NAME,
  });
  const carrier = await createEmployeeProfilePdfCarrier(securePackage);

  return {
    carrier,
    documentId,
    fileName: PROFILE_FILE_NAME,
  };
}
