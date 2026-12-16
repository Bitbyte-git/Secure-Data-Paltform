import { Router } from "express";
import multer from "multer";
import {
  archiveEmployee,
  confirmEmployeeImport,
  createEmployee,
  downloadEmployeeProfilePackage,
  downloadOwnEmployeeProfilePackage,
  getEmployeeById,
  listEmployees,
  previewEmployeeImport,
  updateEmployee,
} from "../controllers/employeeController.js";
import { listEmployeePublicKeys } from "../controllers/deviceController.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { auditSensitiveAction } from "../middleware/auditSensitiveAction.js";
import { requireEmployeeDataViewSecret } from "../middleware/employeeDataAccess.js";
import {
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  employeeImportIpRateLimiter,
  employeeImportUserRateLimiter,
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  pdfIpRateLimiter,
  pdfUserRateLimiter,
} from "../middleware/rateLimiter.js";
import {
  validateEmployeeListQuery,
  validateEmployeeUpdate,
} from "../middleware/validateEmployeeRequests.js";
import { validateObjectIdParam } from "../middleware/validateObjectIdParam.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = Router();

router.use(authenticate);

router.post(
  "/",
  authorize("admin"),
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_CREATE_ATTEMPT",
    resourceType: "Employee",
  }),
  createEmployee
);
router.post(
  "/import/preview",
  authorize("admin"),
  employeeImportIpRateLimiter,
  employeeImportUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_IMPORT_PREVIEW_ATTEMPT",
    resourceType: "EmployeeImportBatch",
  }),
  upload.single("file"),
  previewEmployeeImport
);
router.post(
  "/import/confirm",
  authorize("admin"),
  employeeImportIpRateLimiter,
  employeeImportUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_IMPORT_CONFIRM_ATTEMPT",
    resourceType: "EmployeeImportBatch",
  }),
  confirmEmployeeImport
);
router.post(
  "/profile-package",
  authorize("employee"),
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_PROFILE_PACKAGE_DOWNLOAD_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.user.employeeId,
  }),
  downloadOwnEmployeeProfilePackage
);

router.get(
  "/:employeeId/public-keys",
  authorize("admin", "employee"),
  validateObjectIdParam("employeeId"),
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_PUBLIC_KEYS_READ",
    resourceType: "Employee",
    getResourceId: (req) => req.params.employeeId,
  }),
  listEmployeePublicKeys
);
router.post(
  "/:id/profile-package",
  authorize("admin"),
  validateObjectIdParam("id"),
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  requireEmployeeDataViewSecret,
  auditSensitiveAction({
    action: "EMPLOYEE_PROFILE_PACKAGE_ADMIN_DOWNLOAD_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.params.id,
  }),
  downloadEmployeeProfilePackage
);
router.get(
  "/",
  authorize("admin"),
  validateEmployeeListQuery,
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_LIST_DECRYPT_ATTEMPT",
    resourceType: "EmployeeCollection",
  }),
  listEmployees
);
router.get(
  "/:id",
  authorize("admin"),
  validateObjectIdParam("id"),
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  requireEmployeeDataViewSecret,
  auditSensitiveAction({
    action: "EMPLOYEE_DETAIL_DECRYPT_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.params.id,
  }),
  getEmployeeById
);
router.put(
  "/:id",
  authorize("admin"),
  validateObjectIdParam("id"),
  validateEmployeeUpdate,
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  requireEmployeeDataViewSecret,
  auditSensitiveAction({
    action: "EMPLOYEE_UPDATE_DECRYPT_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.params.id,
  }),
  updateEmployee
);
router.delete(
  "/:id",
  authorize("admin"),
  validateObjectIdParam("id"),
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  auditSensitiveAction({
    action: "EMPLOYEE_ARCHIVE_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.params.id,
  }),
  archiveEmployee
);

export default router;
