import { decryptCustomerPayload } from "./envelopeEncryptionService.js";
import { recordAuditLog } from "../../utils/auditLogger.js";

export async function decryptAuthorizedPayload({
  req,
  encryptedPayload,
  action,
  resourceType,
  resourceId,
  operation,
}) {
  const auditContext = {
    req,
    actor: req.user,
    action,
    resourceType,
    resourceId,
    metadata: {
      method: req.method,
      operation,
    },
    required: true,
  };

  await recordAuditLog({
    ...auditContext,
    action: `${action}_ATTEMPT`,
    status: "success",
    metadata: {
      ...auditContext.metadata,
      stage: "authorized_attempt",
    },
  });

  try {
    const payload = await decryptCustomerPayload(encryptedPayload);
    await recordAuditLog({
      ...auditContext,
      status: "success",
    });
    return payload;
  } catch (err) {
    await recordAuditLog({
      ...auditContext,
      status: "failure",
      metadata: {
        ...auditContext.metadata,
        reason: "decryption_failed",
      },
    });
    throw err;
  }
}
