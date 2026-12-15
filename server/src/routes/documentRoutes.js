import { Router } from "express";
import {
  downloadCustomerPdf,
  downloadEmployeePdf,
  generateDocument,
  getDocumentById,
  listDocuments,
} from "../controllers/documentController.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { auditSensitiveAction } from "../middleware/auditSensitiveAction.js";
import { requireEmployeeDataViewSecret } from "../middleware/employeeDataAccess.js";
import {
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  pdfIpRateLimiter,
  pdfUserRateLimiter,
} from "../middleware/rateLimiter.js";
import { validateObjectIdParam } from "../middleware/validateObjectIdParam.js";

const router = Router();

router.use(authenticate);

router.post(
  "/generate/:customerId",
  authorize("admin"),
  validateObjectIdParam("customerId"),
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  auditSensitiveAction({
    action: "CUSTOMER_PDF_GENERATION_ATTEMPT",
    resourceType: "Customer",
    getResourceId: (req) => req.params.customerId,
  }),
  generateDocument
);
router.post(
  "/download/:customerId",
  authorize("admin"),
  validateObjectIdParam("customerId"),
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  auditSensitiveAction({
    action: "CUSTOMER_PDF_DOWNLOAD_ATTEMPT",
    resourceType: "Customer",
    getResourceId: (req) => req.params.customerId,
  }),
  downloadCustomerPdf
);
router.post(
  "/download/employee/:employeeId",
  authorize("admin"),
  validateObjectIdParam("employeeId"),
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  requireEmployeeDataViewSecret,
  auditSensitiveAction({
    action: "EMPLOYEE_PDF_DECRYPTION_ATTEMPT",
    resourceType: "Employee",
    getResourceId: (req) => req.params.employeeId,
  }),
  downloadEmployeePdf
);
router.get("/", authorize("admin"), listDocuments);
router.get(
  "/:id",
  authorize("admin"),
  validateObjectIdParam("id"),
  getDocumentById
);

export default router;
