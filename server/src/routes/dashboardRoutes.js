import { Router } from "express";
import {
  getDashboardStats,
  listAuditLogs,
} from "../controllers/dashboardController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/dashboard", authorize("admin", "operator", "auditor"), getDashboardStats);
router.get("/audit-logs", authorize("admin", "auditor"), listAuditLogs);

export default router;
