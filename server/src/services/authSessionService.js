import { env } from "../config/env.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
} from "../utils/jwt.js";

export const REFRESH_COOKIE_NAME = "sdp_refresh_token";

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.nodeEnv === "production",
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/auth" });
}

export function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions());
}

export async function issueAuthenticatedSession(req, res, user) {
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  await user.save();

  const refreshToken = signRefreshToken(user);

  const refreshSession = await RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    ipAddress: req.ip,
    userAgent: req.get("user-agent") || null,
  });
  const accessToken = signAccessToken(user, refreshSession._id);

  await recordAuditLog({
    req,
    actor: user,
    action: "AUTH_LOGIN_SUCCESS",
    resourceType: "User",
    resourceId: user._id,
  });

  setRefreshCookie(res, refreshToken);
  return {
    accessToken,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      ...(user.employeeId && { employeeId: user.employeeId }),
    },
  };
}
