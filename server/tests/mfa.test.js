import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import jwt from "jsonwebtoken";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { decryptCustomerPayload } from "../src/services/encryption/envelopeEncryptionService.js";
import { mfaVerificationIpRateLimiter } from "../src/middleware/rateLimiter.js";
import { findMatchingRecoveryCode, generateRecoveryCodes, hashRecoveryCodes } from "../src/utils/recoveryCodes.js";
import { createTestUser, TEST_MFA_CHALLENGE_SECRET, startAdminEnrollment } from "./helpers/adminMfa.js";
import {
  generateTotpCode,
  TOTP_PERIOD_SECONDS,
  verifyTotp,
} from "../src/utils/totp.js";

const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

async function postJson(baseUrl, path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { response, data: await response.json() };
}

describe("TOTP and recovery code utilities", () => {
  it("matches RFC 6238 SHA-1 test values using six digits", () => {
    assert.equal(generateTotpCode(RFC_SECRET, 1), "287082");
    assert.equal(
      generateTotpCode(RFC_SECRET, Math.floor(1111111109 / 30)),
      "081804"
    );
    assert.equal(verifyTotp(RFC_SECRET, "287082", 59_000), 1);
    assert.equal(verifyTotp(RFC_SECRET, "287082", 90_000), null);
  });

  it("creates random one-time recovery codes and stores only salted hashes", async () => {
    const codes = generateRecoveryCodes();
    const hashes = await hashRecoveryCodes(codes);

    assert.equal(codes.length, 10);
    assert.equal(new Set(codes).size, codes.length);
    assert.equal(hashes.length, codes.length);
    assert.equal(hashes.some((hash) => codes.includes(hash)), false);
    assert.equal(await findMatchingRecoveryCode(codes[0], hashes), hashes[0]);
    assert.equal(await findMatchingRecoveryCode("not-a-recovery-code", hashes), null);
  });
});

describe("Admin MFA authentication", () => {
  let server;
  let baseUrl;
  let admin;
  let operator;
  let adminPassword;
  let operatorPassword;
  let accessToken;
  let recoveryCodes;
  let totpSecret;
  let refreshCookie;
  let previousChallengeSecret;

  before(async () => {
    previousChallengeSecret = env.mfaChallengeSecret;
    env.mfaChallengeSecret = TEST_MFA_CHALLENGE_SECRET;
    await connectDB();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const adminFixture = await createTestUser("admin");
    admin = adminFixture.user;
    adminPassword = adminFixture.password;
    const operatorFixture = await createTestUser("operator");
    operator = operatorFixture.user;
    operatorPassword = operatorFixture.password;
  });

  after(async () => {
    const userIds = [admin?._id, operator?._id].filter(Boolean);
    if (userIds.length) {
      await MfaChallenge.deleteMany({ userId: { $in: userIds } });
      await RefreshToken.deleteMany({ userId: { $in: userIds } });
      await AuditLog.deleteMany({
        resourceId: { $in: userIds.map((id) => String(id)) },
      });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    env.mfaChallengeSecret = previousChallengeSecret;
    await disconnectDB();
  });

  it("enforces enrollment, MFA login, one-time codes, replay rejection, and session revocation", async () => {
    const challengeToken = await startAdminEnrollment(
      baseUrl,
      admin,
      adminPassword
    );

    const pendingEmployeeResponse = await fetch(`${baseUrl}/employees`, {
      headers: { Authorization: `Bearer ${challengeToken}` },
    });
    assert.equal(pendingEmployeeResponse.status, 401);

    const setupResult = await postJson(
      baseUrl,
      "/auth/mfa/setup",
      {},
      { Authorization: `Bearer ${challengeToken}` }
    );
    assert.equal(setupResult.response.status, 200);
    totpSecret = setupResult.data.data.secret;
    assert.match(setupResult.data.data.qrCodeDataUrl, /^data:image\/png;base64,/u);
    assert.match(setupResult.data.data.provisioningUri, /^otpauth:\/\/totp\//u);

    const pendingUser = await User.findById(admin._id)
      .select("+mfaEnrollmentPending")
      .lean();
    assert.ok(pendingUser.mfaEnrollmentPending.ciphertext);
    assert.equal(
      JSON.stringify(pendingUser.mfaEnrollmentPending).includes(totpSecret),
      false
    );
    const decryptedPendingSecret = await decryptCustomerPayload(
      pendingUser.mfaEnrollmentPending
    );
    assert.equal(decryptedPendingSecret.secret, totpSecret);

    let invalidOtp = "000000";
    while (verifyTotp(totpSecret, invalidOtp) !== null) {
      invalidOtp = String((Number(invalidOtp) + 1) % 1_000_000).padStart(6, "0");
    }
    const invalidSetup = await postJson(
      baseUrl,
      "/auth/mfa/verify-setup",
      { otp: invalidOtp },
      { Authorization: `Bearer ${challengeToken}` }
    );
    assert.equal(invalidSetup.response.status, 401);

    const setupCounter = Math.floor(
      Date.now() / (TOTP_PERIOD_SECONDS * 1000)
    );
    const setupOtp = generateTotpCode(totpSecret, setupCounter);
    const verifiedSetup = await postJson(
      baseUrl,
      "/auth/mfa/verify-setup",
      { otp: setupOtp },
      { Authorization: `Bearer ${challengeToken}` }
    );
    assert.equal(verifiedSetup.response.status, 200);
    assert.equal(verifiedSetup.data.data.recoveryCodes.length, 10);
    assert.equal(verifiedSetup.data.data.secret, undefined);
    assert.ok(verifiedSetup.data.data.accessToken);
    accessToken = verifiedSetup.data.data.accessToken;
    recoveryCodes = verifiedSetup.data.data.recoveryCodes;
    refreshCookie =
      verifiedSetup.response.headers.get("set-cookie")?.split(";")[0];

    const activeUser = await User.findById(admin._id)
      .select("+mfaSecretEncrypted +recoveryCodesHashed")
      .lean();
    assert.equal(activeUser.mfaEnabled, true);
    assert.ok(activeUser.mfaSecretEncrypted.ciphertext);
    assert.equal(
      JSON.stringify(activeUser.mfaSecretEncrypted).includes(totpSecret),
      false
    );
    const decryptedActiveSecret = await decryptCustomerPayload(
      activeUser.mfaSecretEncrypted
    );
    assert.equal(decryptedActiveSecret.secret, totpSecret);
    assert.ok(activeUser.recoveryCodesHashed.every((value) => value.startsWith("scrypt$")));

    const normalUsersResponse = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const normalUsersData = await normalUsersResponse.json();
    assert.equal(normalUsersResponse.status, 200);
    const exposedAdmin = normalUsersData.data.users.find(
      (user) => user._id.toString() === admin._id.toString()
    );
    assert.equal(exposedAdmin.mfaSecretEncrypted, undefined);
    assert.equal(exposedAdmin.recoveryCodesHashed, undefined);

    const statusResponse = await fetch(`${baseUrl}/auth/mfa/status`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const statusData = await statusResponse.json();
    assert.equal(statusResponse.status, 200);
    assert.equal(statusData.data.mfaEnabled, true);
    assert.equal(statusData.data.recoveryCodesRemaining, 10);
    assert.equal(statusData.data.mfaSecretEncrypted, undefined);

    const setupReplay = await postJson(
      baseUrl,
      "/auth/mfa/verify-setup",
      { otp: setupOtp },
      { Authorization: `Bearer ${challengeToken}` }
    );
    assert.equal(setupReplay.response.status, 401);

    const loginResult = await postJson(baseUrl, "/auth/login", {
      email: admin.email,
      password: adminPassword,
    });
    assert.equal(loginResult.response.status, 200);
    assert.equal(loginResult.data.data.mfaRequired, true);
    assert.equal(loginResult.data.data.accessToken, undefined);
    assert.equal(loginResult.response.headers.get("set-cookie"), null);
    const loginChallenge = loginResult.data.data.challengeToken;

    const lockedEmployeeResponse = await fetch(`${baseUrl}/employees`, {
      headers: { Authorization: `Bearer ${loginChallenge}` },
    });
    assert.equal(lockedEmployeeResponse.status, 401);

    const futureCounter =
      Math.floor(Date.now() / (TOTP_PERIOD_SECONDS * 1000)) + 1;
    const validOtp = generateTotpCode(totpSecret, futureCounter);
    const completedLogin = await postJson(baseUrl, "/auth/mfa/verify-login", {
      challengeToken: loginChallenge,
      otp: validOtp,
    });
    assert.equal(completedLogin.response.status, 200);
    accessToken = completedLogin.data.data.accessToken;
    refreshCookie =
      completedLogin.response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(accessToken);

    const employeeResponse = await fetch(`${baseUrl}/employees`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(
      employeeResponse.status,
      200,
      JSON.stringify(await employeeResponse.clone().json())
    );

    const replayChallengeResult = await postJson(baseUrl, "/auth/login", {
      email: admin.email,
      password: adminPassword,
    });
    const replayAttempt = await postJson(
      baseUrl,
      "/auth/mfa/verify-login",
      {
        challengeToken: replayChallengeResult.data.data.challengeToken,
        otp: validOtp,
      }
    );
    assert.equal(replayAttempt.response.status, 401);

    const recoveryLogin = await postJson(baseUrl, "/auth/mfa/verify-login", {
      challengeToken: replayChallengeResult.data.data.challengeToken,
      recoveryCode: recoveryCodes[0],
    });
    assert.equal(recoveryLogin.response.status, 200);
    accessToken = recoveryLogin.data.data.accessToken;

    const reusedRecoveryChallenge = await postJson(baseUrl, "/auth/login", {
      email: admin.email,
      password: adminPassword,
    });
    const reusedRecovery = await postJson(
      baseUrl,
      "/auth/mfa/verify-login",
      {
        challengeToken: reusedRecoveryChallenge.data.data.challengeToken,
        recoveryCode: recoveryCodes[0],
      }
    );
    assert.equal(reusedRecovery.response.status, 401);

    const unauthorizedDisable = await postJson(
      baseUrl,
      "/auth/mfa/disable",
      { password: adminPassword, recoveryCode: recoveryCodes[1] }
    );
    assert.equal(unauthorizedDisable.response.status, 401);

    const operatorLogin = await postJson(baseUrl, "/auth/login", {
      email: operator.email,
      password: operatorPassword,
    });
    assert.equal(operatorLogin.response.status, 200);
    const forbiddenDisable = await postJson(
      baseUrl,
      "/auth/mfa/disable",
      { password: operatorPassword, otp: validOtp },
      { Authorization: `Bearer ${operatorLogin.data.data.accessToken}` }
    );
    assert.equal(forbiddenDisable.response.status, 403);

    const successfulDisable = await postJson(
      baseUrl,
      "/auth/mfa/disable",
      { password: adminPassword, recoveryCode: recoveryCodes[1] },
      { Authorization: `Bearer ${accessToken}` }
    );
    assert.equal(successfulDisable.response.status, 200);
    assert.equal(successfulDisable.data.data.mfaEnabled, false);

    const expiredChallenge = jwt.sign(
      {
        sub: admin._id.toString(),
        tokenUse: "mfa-pending",
        purpose: "login",
        jti: crypto.randomUUID(),
      },
      TEST_MFA_CHALLENGE_SECRET,
      { expiresIn: -1 }
    );
    const expiredResult = await postJson(baseUrl, "/auth/mfa/verify-login", {
      challengeToken: expiredChallenge,
      otp: validOtp,
    });
    assert.equal(expiredResult.response.status, 401);

    const disabledUser = await User.findById(admin._id)
      .select("+mfaSecretEncrypted +recoveryCodesHashed")
      .lean();
    assert.equal(disabledUser.mfaEnabled, false);
    assert.equal(disabledUser.mfaSecretEncrypted, null);
    assert.deepEqual(disabledUser.recoveryCodesHashed, []);
    assert.equal(
      await RefreshToken.countDocuments({
        userId: admin._id,
        revokedAt: null,
      }),
      0
    );

    const oldAccessResponse = await fetch(`${baseUrl}/employees`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(oldAccessResponse.status, 401);

    const revokedRefreshResponse = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: refreshCookie ? { Cookie: refreshCookie } : {},
    });
    assert.equal(revokedRefreshResponse.status, 401);

    const afterDisableLogin = await postJson(baseUrl, "/auth/login", {
      email: admin.email,
      password: adminPassword,
    });
    assert.equal(afterDisableLogin.response.status, 200);
    assert.equal(afterDisableLogin.data.data.mfaSetupRequired, true);
    assert.equal(afterDisableLogin.data.data.accessToken, undefined);

    mfaVerificationIpRateLimiter.resetKey("127.0.0.1");
    const bruteForceResponses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const result = await postJson(baseUrl, "/auth/mfa/verify-login", {
        challengeToken: "invalid-challenge",
        otp: "111111",
      });
      bruteForceResponses.push(result.response.status);
    }
    assert.deepEqual(bruteForceResponses.slice(0, 5), [
      401,
      401,
      401,
      401,
      401,
    ]);
    assert.equal(bruteForceResponses[5], 429);
  });
});
