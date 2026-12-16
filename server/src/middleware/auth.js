import { RefreshToken } from "../models/RefreshToken.js";
import { User } from "../models/User.js";
import { isMfaChallengeActive } from "../services/mfaChallengeService.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { verifyMfaChallenge } from "../utils/mfaChallenge.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { isEmployeeAccountActive } from "../services/employees/employeeAccountAccessService.js";

async function logAuthorizationFailure(req, reason, actor = null) {
  await recordAuditLog({
    req,
    actor,
    action: "AUTHORIZATION_FAILED",
    resourceType: "Authentication",
    status: "failure",
    metadata: {
      method: req.method,
      endpoint: req.path,
      reason,
    },
  });
}

export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    await logAuthorizationFailure(req, "missing_access_token");
    return res.status(401).json({
      status: "error",
      message: "Authentication required",
    });
  }

  let decoded;
  try {
    decoded = verifyAccessToken(authHeader.slice(7));
  } catch {
    await logAuthorizationFailure(req, "invalid_or_expired_access_token");
    return res.status(401).json({
      status: "error",
      message: "Invalid or expired token",
    });
  }

  if (
    typeof decoded.sub !== "string" ||
    typeof decoded.sid !== "string" ||
    decoded.sid.length === 0
  ) {
    await logAuthorizationFailure(req, "invalid_access_session");
    return res.status(401).json({
      status: "error",
      message: "Invalid or expired token",
    });
  }

  try {
    const user = await User.findById(decoded.sub).lean();
    if (
      !user ||
      !user.isActive ||
      !(await isEmployeeAccountActive(user))
    ) {
      await logAuthorizationFailure(req, "inactive_or_missing_user", user);
      return res.status(401).json({
        status: "error",
        message: "Invalid or inactive user",
      });
    }

    const session = await RefreshToken.findOne({
      _id: decoded.sid,
      userId: user._id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select("_id")
      .lean();
    if (!session) {
      await logAuthorizationFailure(req, "revoked_or_expired_session", user);
      return res.status(401).json({
        status: "error",
        message: "Invalid or expired session",
      });
    }

    if (
      user.role === "admin" &&
      (!user.mfaEnabled || decoded.mfaVerified !== true)
    ) {
      await logAuthorizationFailure(req, "admin_mfa_not_completed", user);
      return res.status(401).json({
        status: "error",
        message: "Admin MFA verification required",
      });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function authenticateMfaEnrollment(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    await logAuthorizationFailure(req, "missing_mfa_enrollment_challenge");
    return res.status(401).json({
      status: "error",
      message: "Valid enrollment challenge required",
    });
  }

  let challenge;
  try {
    challenge = verifyMfaChallenge(authHeader.slice(7));
  } catch {
    await logAuthorizationFailure(req, "invalid_mfa_enrollment_challenge");
    return res.status(401).json({
      status: "error",
      message: "Valid enrollment challenge required",
    });
  }

  if (challenge.purpose !== "enrollment") {
    await logAuthorizationFailure(req, "wrong_mfa_challenge_purpose");
    return res.status(401).json({
      status: "error",
      message: "Valid enrollment challenge required",
    });
  }

  try {
    if (!(await isMfaChallengeActive(challenge))) {
      await logAuthorizationFailure(req, "expired_mfa_enrollment_challenge");
      return res.status(401).json({
        status: "error",
        message: "Valid enrollment challenge required",
      });
    }
    const user = await User.findById(challenge.sub)
      .select(
        "+passwordHash +mfaSecretEncrypted +recoveryCodesHashed +mfaEnrollmentPending +mfaEnrollmentExpiresAt"
      );
    if (!user || !user.isActive || user.role !== "admin") {
      await logAuthorizationFailure(
        req,
        "inactive_or_non_admin_enrollment_user",
        user
      );
      return res.status(401).json({
        status: "error",
        message: "Valid enrollment challenge required",
      });
    }
    req.user = user;
    req.mfaChallenge = challenge;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function authorize(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      await logAuthorizationFailure(req, "authentication_required");
      return res.status(401).json({
        status: "error",
        message: "Authentication required",
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      await logAuthorizationFailure(
        req,
        "insufficient_permissions",
        req.user
      );
      return res.status(403).json({
        status: "error",
        message: "Insufficient permissions",
      });
    }
    next();
  };
}
