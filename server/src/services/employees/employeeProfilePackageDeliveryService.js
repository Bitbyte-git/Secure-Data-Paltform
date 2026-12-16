import crypto from "node:crypto";
import { createEmployeeProfilePdfCarrier } from "./employeeProfileCarrierService.js";
import { createEmployeeProfilePackageV2 } from "./employeeProfilePackageService.js";

const PROFILE_FILE_NAME = "employee-profile.pdf";

export async function createEmployeeProfilePackageCarrier(employee, recipient) {
  const documentId = crypto.randomUUID();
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
