import { Router } from "express";
import {
  getDeviceById,
  listDevices,
  registerDevice,
  revokeDevice,
  rotateDeviceKey,
} from "../controllers/deviceController.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { auditSensitiveAction } from "../middleware/auditSensitiveAction.js";
import {
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
} from "../middleware/rateLimiter.js";

const router = Router();

router.use(authenticate);
router.post(
  "/register",
  authorize("employee"),
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_DEVICE_REGISTER_ATTEMPT",
    resourceType: "EmployeeDevice",
    getResourceId: (req) => req.body?.deviceId,
  }),
  registerDevice
);
router.get(
  "/",
  authorize("admin"),
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  listDevices
);
router.get(
  "/:deviceId",
  authorize("admin", "employee"),
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  getDeviceById
);
router.post(
  "/:deviceId/revoke",
  authorize("admin"),
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_DEVICE_REVOKE_ATTEMPT",
    resourceType: "EmployeeDevice",
    getResourceId: (req) => req.params.deviceId,
  }),
  revokeDevice
);
router.post(
  "/:deviceId/rotate-key",
  authorize("employee"),
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_DEVICE_KEY_ROTATE_ATTEMPT",
    resourceType: "EmployeeDevice",
    getResourceId: (req) => req.params.deviceId,
  }),
  rotateDeviceKey
);

export default router;
