import crypto from "node:crypto";
import { env } from "../config/env.js";
import { recordAuditLog } from "../utils/auditLogger.js";

export async function requireEmployeeDataViewSecret(req, res, next) {
  const expectedSecret = env.employeeDataViewSecret;
  if (!expectedSecret) {
    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_DATA_UNLOCK_FAILED",
      resourceType: "Employee",
      resourceId: req.params.id || req.params.employeeId || null,
      status: "failure",
      metadata: {
        method: req.method,
        operation: "employee_data_unlock",
        reason: "unlock_not_configured",
      },
    });
    return res.status(503).json({
      status: "error",
      message: "Employee data access is not configured",
    });
  }

  const providedSecret = req.get("x-employee-view-secret") || "";
  const expectedDigest = crypto
    .createHash("sha256")
    .update(expectedSecret, "utf8")
    .digest();
  const providedDigest = crypto
    .createHash("sha256")
    .update(providedSecret, "utf8")
    .digest();

  if (
    !providedSecret ||
    !crypto.timingSafeEqual(providedDigest, expectedDigest)
  ) {
    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_DATA_UNLOCK_FAILED",
      resourceType: "Employee",
      resourceId: req.params.id || req.params.employeeId || null,
      status: "failure",
      metadata: {
        method: req.method,
        operation: "employee_data_unlock",
        reason: "invalid_unlock_secret",
      },
    });
    return res.status(403).json({
      status: "error",
      message: "Employee data unlock failed",
    });
  }

  return next();
}
