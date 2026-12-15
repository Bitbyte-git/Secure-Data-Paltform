import { decryptAuthorizedPayload } from "../encryption/authorizedDecryptionService.js";

export function decryptEmployeePayload(
  req,
  encryptedPayload,
  resourceId,
  resourceType = "Employee"
) {
  return decryptAuthorizedPayload({
    req,
    encryptedPayload,
    action: "EMPLOYEE_DECRYPTION",
    resourceType,
    resourceId,
    operation: "employee_data_decryption",
  });
}
