import { Router } from "express";
import {
  getWhatsAppStatus,
  handleWebhook,
  listDeliveries,
  sendWhatsAppDocument,
  verifyWebhook,
} from "../controllers/whatsappController.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { auditSensitiveAction } from "../middleware/auditSensitiveAction.js";
import {
  whatsappIpRateLimiter,
  whatsappUserRateLimiter,
} from "../middleware/rateLimiter.js";
import { validateObjectIdBody } from "../middleware/validateObjectIdParam.js";

const router = Router();

router.get("/webhook", verifyWebhook);
router.post("/webhook", handleWebhook);

router.use(authenticate);
router.get("/status", authorize("admin", "operator", "auditor"), getWhatsAppStatus);
router.post(
  "/send",
  authorize("admin"),
  validateObjectIdBody("documentId"),
  whatsappIpRateLimiter,
  whatsappUserRateLimiter,
  auditSensitiveAction({
    action: "WHATSAPP_DOCUMENT_SEND_ATTEMPT",
    resourceType: "Document",
    getResourceId: (req) => req.body.documentId,
  }),
  sendWhatsAppDocument
);
router.get(
  "/deliveries",
  authorize("admin"),
  whatsappIpRateLimiter,
  whatsappUserRateLimiter,
  listDeliveries
);

export default router;
