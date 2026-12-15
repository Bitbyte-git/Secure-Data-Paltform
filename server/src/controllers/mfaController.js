import QRCode from "qrcode";
import { RefreshToken } from "../models/RefreshToken.js";
import { User } from "../models/User.js";
import {
  clearRefreshCookie,
  issueAuthenticatedSession,
} from "../services/authSessionService.js";
import {
  consumeMfaChallenge,
  isMfaChallengeActive,
} from "../services/mfaChallengeService.js";
import { decryptCustomerPayload, encryptCustomerPayload } from "../services/encryption/envelopeEncryptionService.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import {
  findMatchingRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCodes,
} from "../utils/recoveryCodes.js";
import {
  buildTotpProvisioningUri,
  generateTotpSecret,
  TOTP_PERIOD_SECONDS,
  verifyTotp,
} from "../utils/totp.js";
import { verifyMfaChallenge } from "../utils/mfaChallenge.js";
import { verifyPassword } from "../utils/password.js";

const ENROLLMENT_TTL_MS = 10 * 60 * 1000;
const MAX_MFA_FAILURES = 5;
const MFA_LOCK_MS = 15 * 60 * 1000;
const INVALID_MFA_MESSAGE = "Invalid authentication challenge or verification code";

function selectMfaFields(query) {
  return query.select(
    "+passwordHash +mfaSecretEncrypted +recoveryCodesHashed +mfaEnrollmentPending +mfaEnrollmentExpiresAt +mfaLastUsedAt +mfaFailedAttempts +mfaLockUntil"
  );
}

function isMfaLocked(user) {
  return Boolean(user.mfaLockUntil && user.mfaLockUntil > new Date());
}

async function recordMfaFailure(req, user, action, reason) {
  if (user) {
    const updatedUser = await User.findByIdAndUpdate(
      user._id,
      { $inc: { mfaFailedAttempts: 1 } },
      { returnDocument: "after" }
    )
      .select("+mfaFailedAttempts")
      .lean();

    if (updatedUser?.mfaFailedAttempts >= MAX_MFA_FAILURES) {
      await User.updateOne(
        { _id: user._id },
        { $set: { mfaLockUntil: new Date(Date.now() + MFA_LOCK_MS) } }
      );
    }
  }

  await recordAuditLog({
    req,
    actor: user,
    action,
    resourceType: "User",
    resourceId: user?._id,
    status: "failure",
    metadata: { reason },
  });
}

async function consumeTotp(user, code) {
  if (!user.mfaSecretEncrypted) return false;
  const secretPayload = await decryptCustomerPayload(user.mfaSecretEncrypted);
  const counter = verifyTotp(secretPayload.secret, code);
  if (counter === null) return false;

  const acceptedStep = new Date(counter * TOTP_PERIOD_SECONDS * 1000);
  const result = await User.updateOne(
    {
      _id: user._id,
      mfaEnabled: true,
      $or: [
        { mfaLastUsedAt: null },
        { mfaLastUsedAt: { $lt: acceptedStep } },
      ],
    },
    {
      $set: {
        mfaLastUsedAt: acceptedStep,
        mfaFailedAttempts: 0,
        mfaLockUntil: null,
      },
    }
  );
  return result.modifiedCount === 1;
}

async function consumeRecoveryCode(user, recoveryCode, req) {
  const matchingHash = await findMatchingRecoveryCode(
    recoveryCode,
    user.recoveryCodesHashed || []
  );
  if (!matchingHash) return false;

  const result = await User.updateOne(
    {
      _id: user._id,
      mfaEnabled: true,
      recoveryCodesHashed: matchingHash,
    },
    {
      $pull: { recoveryCodesHashed: matchingHash },
      $set: { mfaFailedAttempts: 0, mfaLockUntil: null },
    }
  );
  if (result.modifiedCount !== 1) return false;

  await recordAuditLog({
    req,
    actor: user,
    action: "AUTH_MFA_RECOVERY_CODE_USED",
    resourceType: "User",
    resourceId: user._id,
  });
  return true;
}

async function verifySecondFactor(user, body, req) {
  const otp = typeof body.otp === "string" ? body.otp.trim() : "";
  const recoveryCode =
    typeof body.recoveryCode === "string" ? body.recoveryCode.trim() : "";

  if (Boolean(otp) === Boolean(recoveryCode)) return false;
  if (otp) return consumeTotp(user, otp);
  return consumeRecoveryCode(user, recoveryCode, req);
}

async function requireRecentPasswordAndFactor(req, res, user) {
  if (isMfaLocked(user)) {
    res.status(429).json({
      status: "error",
      message: "Too many MFA attempts. Please try again later.",
    });
    return false;
  }

  const password =
    typeof req.body?.password === "string" ? req.body.password : "";
  const passwordIsValid =
    password.length > 0 &&
    (await verifyPassword(password, user.passwordHash));
  const factorIsValid =
    passwordIsValid &&
    (await verifySecondFactor(user, req.body || {}, req));

  if (!factorIsValid) {
    await recordMfaFailure(req, user, "AUTH_MFA_MANAGEMENT_FAILED", "invalid_reauthentication");
    res.status(401).json({
      status: "error",
      message: "Recent password and valid MFA verification required",
    });
    return false;
  }
  return true;
}

async function getChallengeFromRequest(req, purpose) {
  const challengeToken =
    typeof req.body?.challengeToken === "string"
      ? req.body.challengeToken
      : "";
  if (!challengeToken) return null;

  let challenge;
  try {
    challenge = verifyMfaChallenge(challengeToken);
  } catch {
    return null;
  }

  if (
    challenge.purpose !== purpose ||
    !(await isMfaChallengeActive(challenge))
  ) {
    return null;
  }
  return challenge;
}

export async function setupMfa(req, res, next) {
  try {
    const user = req.user;
    if (user.mfaEnabled) {
      return res.status(409).json({
        status: "error",
        message: "MFA is already enabled",
      });
    }

    const secret = generateTotpSecret();
    const encryptedPendingSecret = await encryptCustomerPayload(
      { secret },
      `user-mfa-enrollment:${user._id}`
    );
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
    user.mfaEnrollmentPending = encryptedPendingSecret;
    user.mfaEnrollmentExpiresAt = expiresAt;
    await user.save();

    const issuer = "SecureData Platform";
    const provisioningUri = buildTotpProvisioningUri(
      user.email,
      secret,
      issuer
    );
    const qrCodeDataUrl = await QRCode.toDataURL(provisioningUri, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 240,
    });

    await recordAuditLog({
      req,
      actor: user,
      action: "AUTH_MFA_ENROLLMENT_STARTED",
      resourceType: "User",
      resourceId: user._id,
    });

    return res.json({
      status: "success",
      data: {
        secret,
        provisioningUri,
        qrCodeDataUrl,
        expiresAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function verifyMfaSetup(req, res, next) {
  try {
    const user = req.user;
    const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
    if (isMfaLocked(user)) {
      return res.status(429).json({
        status: "error",
        message: "Too many MFA attempts. Please try again later.",
      });
    }

    if (
      user.mfaEnabled ||
      !user.mfaEnrollmentPending ||
      !user.mfaEnrollmentExpiresAt ||
      user.mfaEnrollmentExpiresAt <= new Date() ||
      !/^\d{6}$/u.test(otp)
    ) {
      await recordMfaFailure(
        req,
        user,
        "AUTH_MFA_ENROLLMENT_FAILED",
        "invalid_enrollment_code_or_expired"
      );
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }

    const pendingPayload = await decryptCustomerPayload(
      user.mfaEnrollmentPending
    );
    const counter = verifyTotp(pendingPayload.secret, otp);
    if (counter === null) {
      await recordMfaFailure(
        req,
        user,
        "AUTH_MFA_ENROLLMENT_FAILED",
        "invalid_enrollment_code"
      );
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }

    const recoveryCodes = generateRecoveryCodes();
    const recoveryCodesHashed = await hashRecoveryCodes(recoveryCodes);
    const encryptedSecret = await encryptCustomerPayload(
      { secret: pendingPayload.secret },
      `user-mfa:${user._id}`
    );
    const verifiedAt = new Date();
    const acceptedStep = new Date(counter * TOTP_PERIOD_SECONDS * 1000);
    if (!(await consumeMfaChallenge(req.mfaChallenge))) {
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }
    const activated = await User.updateOne(
      {
        _id: user._id,
        mfaEnabled: false,
        mfaEnrollmentExpiresAt: { $gt: verifiedAt },
      },
      {
        $set: {
          mfaEnabled: true,
          mfaSecretEncrypted: encryptedSecret,
          mfaVerifiedAt: verifiedAt,
          mfaLastUsedAt: acceptedStep,
          recoveryCodesHashed,
          mfaFailedAttempts: 0,
          mfaLockUntil: null,
          mfaEnrollmentPending: null,
          mfaEnrollmentExpiresAt: null,
        },
      }
    );

    if (activated.modifiedCount !== 1) {
      return res.status(409).json({
        status: "error",
        message: "MFA enrollment expired or was already completed",
      });
    }

    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: verifiedAt } }
    );

    const activatedUser = await User.findById(user._id).select("+passwordHash");
    const session = await issueAuthenticatedSession(req, res, activatedUser);
    await recordAuditLog({
      req,
      actor: activatedUser,
      action: "AUTH_MFA_ENROLLMENT_COMPLETED",
      resourceType: "User",
      resourceId: activatedUser._id,
    });

    return res.json({
      status: "success",
      data: {
        ...session,
        mfaEnabled: true,
        recoveryCodes,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function verifyMfaLogin(req, res, next) {
  try {
    const challenge = await getChallengeFromRequest(req, "login");
    if (!challenge) {
      await recordMfaFailure(
        req,
        null,
        "AUTH_MFA_LOGIN_FAILED",
        "invalid_challenge"
      );
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }

    const user = await selectMfaFields(
      User.findById(challenge.sub)
    );
    if (!user || !user.isActive || user.role !== "admin" || !user.mfaEnabled) {
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }
    if (isMfaLocked(user)) {
      return res.status(429).json({
        status: "error",
        message: "Too many MFA attempts. Please try again later.",
      });
    }

    if (!(await verifySecondFactor(user, req.body || {}, req))) {
      await recordMfaFailure(
        req,
        user,
        "AUTH_MFA_LOGIN_FAILED",
        "invalid_verification"
      );
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }

    if (!(await consumeMfaChallenge(challenge))) {
      return res.status(401).json({
        status: "error",
        message: INVALID_MFA_MESSAGE,
      });
    }

    const session = await issueAuthenticatedSession(req, res, user);
    return res.json({ status: "success", data: session });
  } catch (err) {
    return next(err);
  }
}

export async function getMfaStatus(req, res, next) {
  try {
    const user = await User.findById(req.user._id).select(
      "+recoveryCodesHashed"
    );
    if (!user) {
      return res.status(404).json({
        status: "error",
        message: "User not found",
      });
    }
    return res.json({
      status: "success",
      data: {
        mfaEnabled: user.mfaEnabled,
        verifiedAt: user.mfaVerifiedAt,
        lastUsedAt: user.mfaLastUsedAt,
        recoveryCodesRemaining: user.recoveryCodesHashed.length,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function disableMfa(req, res, next) {
  try {
    const user = await selectMfaFields(User.findById(req.user._id));
    if (!user || !user.mfaEnabled) {
      return res.status(409).json({
        status: "error",
        message: "MFA is not enabled",
      });
    }
    if (!(await requireRecentPasswordAndFactor(req, res, user))) return;

    const disabledAt = new Date();
    await User.updateOne(
      { _id: user._id, mfaEnabled: true },
      {
        $set: {
          mfaEnabled: false,
          mfaSecretEncrypted: null,
          mfaVerifiedAt: null,
          recoveryCodesHashed: [],
          mfaLastUsedAt: null,
          mfaEnrollmentPending: null,
          mfaEnrollmentExpiresAt: null,
          mfaFailedAttempts: 0,
          mfaLockUntil: null,
        },
      }
    );
    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: disabledAt } }
    );
    clearRefreshCookie(res);

    await recordAuditLog({
      req,
      actor: user,
      action: "AUTH_MFA_DISABLED",
      resourceType: "User",
      resourceId: user._id,
    });
    return res.json({
      status: "success",
      data: { mfaEnabled: false, reauthenticationRequired: true },
    });
  } catch (err) {
    return next(err);
  }
}

export async function regenerateRecoveryCodes(req, res, next) {
  try {
    const user = await selectMfaFields(User.findById(req.user._id));
    if (!user || !user.mfaEnabled) {
      return res.status(409).json({
        status: "error",
        message: "MFA is not enabled",
      });
    }
    if (!(await requireRecentPasswordAndFactor(req, res, user))) return;

    const recoveryCodes = generateRecoveryCodes();
    const recoveryCodesHashed = await hashRecoveryCodes(recoveryCodes);
    await User.updateOne(
      { _id: user._id, mfaEnabled: true },
      { $set: { recoveryCodesHashed } }
    );

    await recordAuditLog({
      req,
      actor: user,
      action: "AUTH_MFA_RECOVERY_CODES_REGENERATED",
      resourceType: "User",
      resourceId: user._id,
    });
    return res.json({
      status: "success",
      data: { recoveryCodes },
    });
  } catch (err) {
    return next(err);
  }
}
