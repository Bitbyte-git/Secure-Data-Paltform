import { Router } from "express";
import {
  getEncryptionStatus,
  rotateKeys,
  verifyEncryption,
} from "../controllers/encryptionController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/status", authorize("admin", "operator", "auditor"), getEncryptionStatus);
router.post("/verify", authorize("admin"), verifyEncryption);
router.post("/rotate", authorize("admin"), rotateKeys);

export default router;
