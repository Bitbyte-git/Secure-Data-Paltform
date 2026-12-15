import { Router } from "express";
import {
  disableMfa,
  getMfaStatus,
  regenerateRecoveryCodes,
  setupMfa,
  verifyMfaLogin,
  verifyMfaSetup,
} from "../controllers/mfaController.js";
import { login, logout, me, refresh } from "../controllers/authController.js";
import {
  authenticate,
  authenticateMfaEnrollment,
  authorize,
} from "../middleware/auth.js";
import {
  authRateLimiter,
  loginAccountRateLimiter,
  loginIpRateLimiter,
  mfaSetupIpRateLimiter,
  mfaVerificationIpRateLimiter,
} from "../middleware/rateLimiter.js";

const router = Router();

router.post("/login", loginIpRateLimiter, loginAccountRateLimiter, login);
router.post("/refresh", authRateLimiter, refresh);
router.post("/logout", authRateLimiter, authenticate, logout);
router.get("/me", authRateLimiter, authenticate, me);
router.post(
  "/mfa/setup",
  mfaSetupIpRateLimiter,
  authenticateMfaEnrollment,
  authorize("admin"),
  setupMfa
);
router.post(
  "/mfa/verify-setup",
  mfaVerificationIpRateLimiter,
  authenticateMfaEnrollment,
  authorize("admin"),
  verifyMfaSetup
);
router.post(
  "/mfa/verify-login",
  mfaVerificationIpRateLimiter,
  verifyMfaLogin
);
router.get(
  "/mfa/status",
  authRateLimiter,
  authenticate,
  authorize("admin"),
  getMfaStatus
);
router.post(
  "/mfa/disable",
  authRateLimiter,
  authenticate,
  authorize("admin"),
  mfaVerificationIpRateLimiter,
  disableMfa
);
router.post(
  "/mfa/regenerate-recovery-codes",
  authRateLimiter,
  authenticate,
  authorize("admin"),
  mfaVerificationIpRateLimiter,
  regenerateRecoveryCodes
);

export default router;
