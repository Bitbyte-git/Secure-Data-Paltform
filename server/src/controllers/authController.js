import { RefreshToken } from "../models/RefreshToken.js";
import { User } from "../models/User.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import {
  clearRefreshCookie,
  issueAuthenticatedSession,
  REFRESH_COOKIE_NAME,
  setRefreshCookie,
} from "../services/authSessionService.js";
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js";
import {
  isMfaChallengeConfigured,
} from "../utils/mfaChallenge.js";
import { issueMfaChallenge } from "../services/mfaChallengeService.js";
import { verifyPassword } from "../utils/password.js";
import { loginSchema } from "../validators/authValidator.js";
import { isEmployeeAccountActive } from "../services/employees/employeeAccountAccessService.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000;

export async function login(req, res, next) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        status: "error",
        message: "Validation failed",
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    const { email, password } = parsed.data;
    const user = await User.findOne({ email: email.toLowerCase() }).select(
      "+passwordHash"
    );

    if (
      !user ||
      !user.isActive ||
      !(await isEmployeeAccountActive(user))
    ) {
      await recordAuditLog({
        req,
        action: "AUTH_LOGIN_FAILED",
        resourceType: "User",
        status: "failure",
        metadata: { reason: "user_not_found_or_inactive" },
      });
      return res.status(401).json({
        status: "error",
        message: "Invalid credentials",
      });
    }

    if (user.lockUntil && user.lockUntil > new Date()) {
      await recordAuditLog({
        req,
        actor: user,
        action: "AUTH_LOGIN_FAILED",
        resourceType: "User",
        resourceId: user._id,
        status: "failure",
        metadata: { reason: "account_temporarily_locked" },
      });
      return res.status(401).json({
        status: "error",
        message: "Invalid credentials",
      });
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_TIME_MS);
      }
      await user.save();

      await recordAuditLog({
        req,
        actor: user,
        action: "AUTH_LOGIN_FAILED",
        resourceType: "User",
        resourceId: user._id,
        status: "failure",
        metadata: { reason: "invalid_password" },
      });

      return res.status(401).json({
        status: "error",
        message: "Invalid credentials",
      });
    }

    if (user.role === "admin") {
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
      await user.save();

      if (!isMfaChallengeConfigured()) {
        return res.status(503).json({
          status: "error",
          message: "Admin MFA is unavailable. Contact an administrator.",
        });
      }

      const purpose = user.mfaEnabled ? "login" : "enrollment";
      const challengeToken = await issueMfaChallenge(user, purpose);
      await recordAuditLog({
        req,
        actor: user,
        action: "AUTH_MFA_CHALLENGE_ISSUED",
        resourceType: "User",
        resourceId: user._id,
        metadata: { purpose },
      });

      return res.json({
        status: "success",
        data: {
          mfaRequired: purpose === "login",
          mfaSetupRequired: purpose === "enrollment",
          challengeToken,
        },
      });
    }

    const session = await issueAuthenticatedSession(req, res, user);
    return res.json({ status: "success", data: session });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    if (!token) {
      return res.status(401).json({
        status: "error",
        message: "Refresh token missing",
      });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(token);
    } catch {
      return res.status(401).json({
        status: "error",
        message: "Invalid or expired refresh token",
      });
    }

    const tokenHash = hashToken(token);
    if (decoded.type !== "refresh" || typeof decoded.sub !== "string") {
      return res.status(401).json({
        status: "error",
        message: "Invalid or expired refresh token",
      });
    }

    const now = new Date();
    const stored = await RefreshToken.findOne({
      tokenHash,
      userId: decoded.sub,
      revokedAt: null,
      expiresAt: { $gt: now },
    });

    if (!stored) {
      return res.status(401).json({
        status: "error",
        message: "Refresh token revoked or expired",
      });
    }

    const user = await User.findById(decoded.sub);
    if (
      !user ||
      !user.isActive ||
      !(await isEmployeeAccountActive(user))
    ) {
      return res.status(401).json({
        status: "error",
        message: "User inactive",
      });
    }

    if (
      user.role === "admin" &&
      (!user.mfaEnabled || decoded.mfaVerified !== true)
    ) {
      await RefreshToken.updateOne(
        { _id: stored._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
      clearRefreshCookie(res);
      return res.status(401).json({
        status: "error",
        message: "Admin MFA verification required",
      });
    }

    const rotated = await RefreshToken.findOneAndUpdate(
      { _id: stored._id, revokedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { revokedAt: new Date() } },
      { returnDocument: "before" }
    ).lean();
    if (!rotated) {
      clearRefreshCookie(res);
      return res.status(401).json({
        status: "error",
        message: "Refresh token revoked or expired",
      });
    }

    const newRefreshToken = signRefreshToken(user);
    const newRefreshSession = await RefreshToken.create({
      userId: user._id,
      tokenHash: hashToken(newRefreshToken),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      ipAddress: req.ip,
      userAgent: req.get("user-agent") || null,
    });
    const newAccessToken = signAccessToken(user, newRefreshSession._id);
    setRefreshCookie(res, newRefreshToken);

    return res.json({
      status: "success",
      data: {
        accessToken: newAccessToken,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    if (token) {
      await RefreshToken.updateOne(
        { tokenHash: hashToken(token), revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    if (req.user) {
      await recordAuditLog({
        req,
        actor: req.user,
        action: "AUTH_LOGOUT",
        resourceType: "User",
        resourceId: req.user._id,
      });
    }

    clearRefreshCookie(res);
    return res.json({
      status: "success",
      message: "Logged out successfully",
    });
  } catch (err) {
    next(err);
  }
}

export async function me(req, res) {
  return res.json({
    status: "success",
    data: {
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        ...(req.user.employeeId && { employeeId: req.user.employeeId }),
        lastLoginAt: req.user.lastLoginAt,
      },
    },
  });
}
