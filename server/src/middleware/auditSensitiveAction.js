import { recordAuditLog } from "../utils/auditLogger.js";

export function auditSensitiveAction({
  action,
  resourceType,
  getResourceId = () => null,
}) {
  return async (req, res, next) => {
    try {
      await recordAuditLog({
        req,
        actor: req.user,
        action,
        resourceType,
        resourceId: getResourceId(req),
        status: "success",
        metadata: {
          method: req.method,
          operation: action,
          stage: "authorized_attempt",
        },
        required: true,
      });
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
