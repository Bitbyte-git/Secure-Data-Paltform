import { AuditLog } from "../models/AuditLog.js";

/**
 * Records security and operational events.
 * Never pass plaintext customer data, passwords, tokens, or encryption keys in metadata.
 */
export async function recordAuditLog({
  req = null,
  actor = null,
  action,
  resourceType,
  resourceId = null,
  status = "success",
  metadata = {},
  required = false,
}) {
  try {
    await AuditLog.create({
      actorId: actor?._id || actor?.id || null,
      actorEmail: actor?.email || "system",
      actorRole: actor?.role || "system",
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      status,
      ipAddress: req?.ip || null,
      userAgent: req?.get?.("user-agent") || null,
      metadata,
    });
  } catch (err) {
    if (required) {
      throw new Error("Required audit log write failed", { cause: err });
    }
    console.error("AuditLog write failed");
  }
}
