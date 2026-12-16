import assert from "node:assert/strict";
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
import { decryptCustomerPayload } from "../src/services/encryption/envelopeEncryptionService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

let server;
let baseUrl;
let admin;
let originalKmsProvider;
let originalLocalKekHex;
let originalLocalKekId;
let originalMfaChallengeSecret;
let employeeIdHash;
let employeeDatabaseId;
let employeeData;

describe("Manual employee creation", () => {
  before(async () => {
    originalKmsProvider = env.kms.provider;
    originalLocalKekHex = env.kms.localKekHex;
    originalLocalKekId = env.kms.localKekId;
    originalMfaChallengeSecret = env.mfaChallengeSecret;
    env.kms.provider = "local";
    env.kms.localKekHex = "77".repeat(32);
    env.kms.localKekId = "manual-employee-test-kek";

    await connectDB();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    admin = await createEnrolledAdmin(baseUrl);

    const suffix = Date.now();
    employeeData = {
      Employee_ID: `EMP-MANUAL-${suffix}`,
      Full_Name: "Synthetic Manual Employee",
      Work_Email: `manual-${suffix}@example.test`,
      Phone_Number: "+12025550123",
      Department: "Development",
      Designation: "Engineer",
      Date_of_Joining: "2025-01-15",
      Employment_Type: "Full-time",
    };
    employeeIdHash = computeLookupHash(employeeData.Employee_ID);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (employeeDatabaseId) {
      await Employee.deleteOne({ _id: employeeDatabaseId });
      await AuditLog.deleteMany({ resourceId: String(employeeDatabaseId) });
    }
    if (admin?.user?._id) {
      await MfaChallenge.deleteMany({ userId: admin.user._id });
      await RefreshToken.deleteMany({ userId: admin.user._id });
      await AuditLog.deleteMany({ actorId: admin.user._id });
      await User.deleteOne({ _id: admin.user._id });
    }
    await disconnectDB();
    env.kms.provider = originalKmsProvider;
    env.kms.localKekHex = originalLocalKekHex;
    env.kms.localKekId = originalLocalKekId;
    env.mfaChallengeSecret = originalMfaChallengeSecret;
  });

  it("authenticates and encrypts manual records, validates phones, and rejects duplicates", async () => {
    const endpoint = `${baseUrl}/employees`;
    const unauthenticated = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(employeeData),
    });
    assert.equal(unauthenticated.status, 401);

    const headers = {
      Authorization: `Bearer ${admin.accessToken}`,
      "Content-Type": "application/json",
    };
    const invalidPhone = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...employeeData,
        Phone_Number: "555-INVALID",
      }),
    });
    assert.equal(invalidPhone.status, 400);
    assert.equal(
      await Employee.findOne({ employeeIdHash }).select("_id").lean(),
      null
    );

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(employeeData),
    });
    assert.equal(response.status, 201);
    const responseBody = await response.json();
    employeeDatabaseId = responseBody.data.employee._id;
    assert.equal(responseBody.data.employee.Employee_ID, employeeData.Employee_ID);
    assert.equal(responseBody.data.employee.employmentStatus, "active");

    const stored = await Employee.findById(employeeDatabaseId).lean();
    assert.equal(stored.employeeIdHash, employeeIdHash);
    assert.equal(
      stored.workEmailHash,
      computeLookupHash(employeeData.Work_Email)
    );
    assert.equal(
      stored.phoneNumberHash,
      computeLookupHash("12025550123")
    );
    const serialized = JSON.stringify(stored);
    assert.equal(serialized.includes(employeeData.Full_Name), false);
    assert.equal(serialized.includes(employeeData.Work_Email), false);
    assert.equal(serialized.includes(employeeData.Phone_Number), false);

    const decrypted = await decryptCustomerPayload(
      stored.encryptedData,
      "local"
    );
    assert.equal(decrypted.Employee_ID, employeeData.Employee_ID);
    assert.equal(decrypted.Work_Email, employeeData.Work_Email);
    assert.equal(decrypted.Employment_Status, "Active");

    const duplicate = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(employeeData),
    });
    assert.equal(duplicate.status, 409);

    const auditEvent = await AuditLog.findOne({
      action: "EMPLOYEE_CREATE",
      resourceId: String(employeeDatabaseId),
    }).lean();
    assert.ok(auditEvent);
    assert.equal(auditEvent.actorRole, "admin");
  });
});
