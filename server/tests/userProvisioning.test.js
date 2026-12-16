import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Employee } from "../src/models/Employee.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

let server;
let baseUrl;
let admin;
let operator;
let employee;
let mismatchedEmployee;
let originalMfaChallengeSecret;
let operatorAccessToken;

async function createEmployeeRecord(email, employeeId, createdBy) {
  const employeeIdHash = computeLookupHash(employeeId);
  return Employee.create({
    employeeIdHash,
    workEmailHash: computeLookupHash(email),
    departmentHash: computeLookupHash("Test Department"),
    encryptedData: {
      ciphertext: "test-ciphertext",
      nonce: "test-nonce",
      authTag: "test-tag",
      algorithm: "aes-256-gcm",
      keyId: "test-key",
      keyVersion: 1,
      wrappedDek: "test-wrapped-dek",
      aadContext: `employee:${employeeIdHash}`,
    },
    createdBy,
  });
}

describe("Admin employee account correction", () => {
  before(async () => {
    originalMfaChallengeSecret = env.mfaChallengeSecret;
    await connectDB();

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    admin = await createEnrolledAdmin(baseUrl);

    const suffix = crypto.randomUUID();
    const email = `employee-conversion-${suffix}@example.test`;
    const password = "Employee-Conversion-Test-123!";
    operator = await User.create({
      name: "Employee Conversion Test",
      email,
      passwordHash: await hashPassword(password),
      role: "operator",
    });
    employee = await createEmployeeRecord(
      email,
      `EMP-CONVERSION-${suffix}`,
      admin.user._id
    );
    mismatchedEmployee = await createEmployeeRecord(
      `different-${suffix}@example.test`,
      `EMP-MISMATCH-${suffix}`,
      admin.user._id
    );

    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginResponse.status, 200);
    const loginBody = await loginResponse.json();
    operatorAccessToken = loginBody.data.accessToken;
  });

  after(async () => {
    const userIds = [admin?.user?._id, operator?._id].filter(Boolean);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (employee?._id || mismatchedEmployee?._id) {
      await Employee.deleteMany({
        _id: {
          $in: [employee?._id, mismatchedEmployee?._id].filter(Boolean),
        },
      });
    }
    if (userIds.length > 0) {
      await MfaChallenge.deleteMany({ userId: { $in: userIds } });
      await RefreshToken.deleteMany({ userId: { $in: userIds } });
      await AuditLog.deleteMany({
        $or: [
          { actorId: { $in: userIds } },
          { resourceId: { $in: userIds.map(String) } },
        ],
      });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await disconnectDB();
    env.mfaChallengeSecret = originalMfaChallengeSecret;
  });

  it("only lets an admin convert an operator to its matching active employee", async () => {
    const endpoint = `${baseUrl}/users/${operator._id}/convert-to-employee`;
    const unauthenticated = await fetch(endpoint, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeId: employee._id }),
    });
    assert.equal(unauthenticated.status, 401);

    const nonAdmin = await fetch(endpoint, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${operatorAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ employeeId: employee._id }),
    });
    assert.equal(nonAdmin.status, 403);

    const headers = {
      Authorization: `Bearer ${admin.accessToken}`,
      "Content-Type": "application/json",
    };
    const mismatch = await fetch(endpoint, {
      method: "PUT",
      headers,
      body: JSON.stringify({ employeeId: mismatchedEmployee._id }),
    });
    assert.equal(mismatch.status, 400);
    assert.equal((await User.findById(operator._id).lean()).role, "operator");

    const response = await fetch(endpoint, {
      method: "PUT",
      headers,
      body: JSON.stringify({ employeeId: employee._id }),
    });
    assert.equal(response.status, 200);
    const responseBody = await response.json();
    assert.equal(responseBody.data.user.role, "employee");
    assert.equal(responseBody.data.user.employeeId, String(employee._id));
    assert.equal("passwordHash" in responseBody.data.user, false);

    const convertedUser = await User.findById(operator._id).select("+passwordHash");
    assert.equal(convertedUser.role, "employee");
    assert.equal(String(convertedUser.employeeId), String(employee._id));
    assert.equal(
      await verifyPassword("Employee-Conversion-Test-123!", convertedUser.passwordHash),
      true
    );

    const refreshSessions = await RefreshToken.find({ userId: operator._id }).lean();
    assert.ok(refreshSessions.length > 0);
    assert.ok(refreshSessions.every((session) => session.revokedAt instanceof Date));

    const oldSessionResponse = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${operatorAccessToken}` },
    });
    assert.equal(oldSessionResponse.status, 401);

    const auditEvent = await AuditLog.findOne({
      action: "USER_CONVERT_TO_EMPLOYEE",
      resourceId: String(operator._id),
    }).lean();
    assert.ok(auditEvent);
    assert.equal(auditEvent.actorRole, "admin");
  });
});
