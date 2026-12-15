import crypto from "node:crypto";
import assert from "node:assert/strict";
import { env } from "../../src/config/env.js";
import { User } from "../../src/models/User.js";
import { hashPassword } from "../../src/utils/password.js";
import { generateTotpCode, TOTP_PERIOD_SECONDS } from "../../src/utils/totp.js";

export const TEST_MFA_CHALLENGE_SECRET =
  "test-only-mfa-challenge-secret-not-for-production";

export async function createTestUser(role = "admin") {
  env.mfaChallengeSecret = TEST_MFA_CHALLENGE_SECRET;
  const suffix = crypto.randomUUID();
  const password = "Test-Admin-Password-984!";
  const user = await User.create({
    name: `MFA ${role} test`,
    email: `mfa-${role}-${suffix}@example.test`,
    passwordHash: await hashPassword(password),
    role,
  });
  return { user, password };
}

export async function startAdminEnrollment(baseUrl, user, password) {
  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password }),
  });
  const loginData = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.equal(loginData.data.mfaSetupRequired, true);
  assert.equal(loginData.data.accessToken, undefined);
  return loginData.data.challengeToken;
}

export async function setupAdminMfa(baseUrl, user, password) {
  const challengeToken = await startAdminEnrollment(baseUrl, user, password);
  const setupResponse = await fetch(`${baseUrl}/auth/mfa/setup`, {
    method: "POST",
    headers: { Authorization: `Bearer ${challengeToken}` },
  });
  const setupData = await setupResponse.json();
  assert.equal(setupResponse.status, 200);

  const counter = Math.floor(Date.now() / (TOTP_PERIOD_SECONDS * 1000));
  const otp = generateTotpCode(setupData.data.secret, counter);
  const verifyResponse = await fetch(`${baseUrl}/auth/mfa/verify-setup`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${challengeToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ otp }),
  });
  const verifyData = await verifyResponse.json();
  assert.equal(verifyResponse.status, 200);
  return {
    accessToken: verifyData.data.accessToken,
    recoveryCodes: verifyData.data.recoveryCodes,
    secret: setupData.data.secret,
    password,
  };
}

export async function createEnrolledAdmin(baseUrl) {
  const { user, password } = await createTestUser("admin");
  const session = await setupAdminMfa(baseUrl, user, password);
  return { user, ...session };
}

export async function createOperatorSession(baseUrl) {
  const { user, password } = await createTestUser("operator");
  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password }),
  });
  const loginData = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.ok(loginData.data.accessToken);
  return { user, password, accessToken: loginData.data.accessToken };
}
