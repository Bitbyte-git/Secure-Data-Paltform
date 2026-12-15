import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Document } from "../src/models/Document.js";
import { Employee } from "../src/models/Employee.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { WhatsAppDelivery } from "../src/models/WhatsAppDelivery.js";
import { createRateLimiters } from "../src/middleware/rateLimiter.js";
import { encryptCustomerPayload } from "../src/services/encryption/envelopeEncryptionService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { verifyAccessToken } from "../src/utils/jwt.js";
import {
  createEnrolledAdmin,
  createOperatorSession,
} from "./helpers/adminMfa.js";

async function listen(testApp) {
  const server = http.createServer(testApp);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  };
}

async function close(server) {
  if (server) await new Promise((resolve) => server.close(resolve));
}

describe("Rate limiting and trusted client IPs", () => {
  it("limits failed login attempts by account across forwarded IP values and resets on success", async () => {
    const auditEvents = [];
    const limiters = createRateLimiters({
      config: {
        ...env.rateLimits,
        loginWindowMs: 60_000,
        loginIpMax: 20,
        loginAccountMax: 2,
      },
      audit: async (event) => auditEvents.push(event),
      storeFactory: () => undefined,
    });
    const testApp = express();
    testApp.set("trust proxy", 0);
    testApp.use(express.json());
    testApp.post("/login", limiters.loginAccountRateLimiter, (req, res) => {
      return res.status(req.body.valid ? 200 : 401).json({ status: "done" });
    });
    const { server, baseUrl } = await listen(testApp);

    try {
      const request = async (valid, forwardedFor) =>
        fetch(`${baseUrl}/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": forwardedFor,
          },
          body: JSON.stringify({
            email: "Admin@Example.test",
            valid,
          }),
        });

      assert.equal((await request(false, "198.51.100.1")).status, 401);
      assert.equal((await request(true, "198.51.100.2")).status, 200);
      assert.equal((await request(false, "198.51.100.3")).status, 401);

      const limited = await request(false, "198.51.100.4");
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get("retry-after")) > 0);
      assert.deepEqual(await limited.json(), {
        status: "error",
        message: "Too many requests. Please try again later.",
      });
      assert.equal(auditEvents.length, 1);
      assert.equal(auditEvents[0].metadata.limiter, "login-account");
      assert.doesNotMatch(JSON.stringify(auditEvents[0].metadata), /example\.test/u);
    } finally {
      await close(server);
    }
  });

  it("does not trust arbitrary X-Forwarded-For values when proxy trust is disabled", async () => {
    const auditEvents = [];
    const limiters = createRateLimiters({
      config: {
        ...env.rateLimits,
        loginWindowMs: 60_000,
        loginIpMax: 1,
        loginAccountMax: 20,
      },
      audit: async (event) => auditEvents.push(event),
      storeFactory: () => undefined,
    });
    const testApp = express();
    testApp.set("trust proxy", 0);
    testApp.use(express.json());
    testApp.post("/login", limiters.loginIpRateLimiter, (_req, res) => {
      return res.status(401).json({ status: "error" });
    });
    const { server, baseUrl } = await listen(testApp);

    try {
      const request = (forwardedFor) =>
        fetch(`${baseUrl}/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": forwardedFor,
          },
          body: JSON.stringify({}),
        });

      assert.equal((await request("198.51.100.10")).status, 401);
      const limited = await request("203.0.113.20");
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get("retry-after")) > 0);
      assert.equal(auditEvents.length, 1);
    } finally {
      await close(server);
    }
  });
});

describe("Admin MFA and employee data authorization", () => {
  let server;
  let baseUrl;
  let admin;
  let operator;
  let employeeId;
  let documentId;
  let provider;
  let originalUnwrapDek;
  let kmsDecryptCalls = 0;
  let previousMfaChallengeSecret;
  let previousEmployeeDataViewSecret;
  let previousKmsProvider;
  let previousWhatsAppMockMode;
  const createdUserIds = [];
  const employeeViewSecret = "test-only-employee-view-secret";
  const employeeData = {
    Employee_ID: "SEC-HARDEN-001",
    Full_Name: "Security Test Employee",
    Work_Email: "employee-security-test@example.test",
    Phone_Number: "+15551234567",
    Department: "Security",
    Designation: "Engineer",
    Date_of_Joining: "2020-01-01",
    Date_of_Birth: "1990-01-02",
    Address: "Test address",
    Salary_INR: "100000",
    Bank_Account_Number: "123456789",
    IFSC_Code: "TEST0000001",
    PAN_Number: "TEST1234",
  };

  before(async () => {
    previousMfaChallengeSecret = env.mfaChallengeSecret;
    previousEmployeeDataViewSecret = env.employeeDataViewSecret;
    previousKmsProvider = env.kms.provider;
    previousWhatsAppMockMode = env.whatsapp.mockMode;
    env.employeeDataViewSecret = employeeViewSecret;
    env.kms.provider = "local";
    env.whatsapp.mockMode = true;

    await connectDB();
    const listening = await listen(app);
    server = listening.server;
    baseUrl = `${listening.baseUrl}/api`;
    admin = await createEnrolledAdmin(baseUrl);
    operator = await createOperatorSession(baseUrl);

    const employeeIdHash = computeLookupHash(employeeData.Employee_ID);
    const encryptedData = await encryptCustomerPayload(
      employeeData,
      `employee:${employeeIdHash}`,
      "local"
    );
    const employee = await Employee.create({
      employeeIdHash,
      workEmailHash: computeLookupHash(employeeData.Work_Email),
      departmentHash: computeLookupHash(employeeData.Department),
      encryptedData,
      createdBy: admin.user._id,
    });
    employeeId = employee._id;

    const document = await Document.create({
      employeeId,
      fileName: `${employeeData.Employee_ID}.pdf`,
      encryptionStandard: "PDF-AES-256-R6",
      encryptionRevision: 6,
      status: "encrypted",
      passwordPolicyUsed: "employee_dob_phone",
      generatedBy: admin.user._id,
    });
    documentId = document._id;

    const { getKmsProvider } = await import(
      "../src/services/key-management/kmsProviderFactory.js"
    );
    provider = getKmsProvider("local");
    originalUnwrapDek = provider.unwrapDek.bind(provider);
    provider.unwrapDek = async (...args) => {
      kmsDecryptCalls += 1;
      return originalUnwrapDek(...args);
    };
  });

  after(async () => {
    if (provider && originalUnwrapDek) {
      provider.unwrapDek = originalUnwrapDek;
    }
    if (documentId) {
      await WhatsAppDelivery.deleteMany({ documentId });
      await Document.deleteOne({ _id: documentId });
    }
    if (employeeId) {
      await Employee.deleteOne({ _id: employeeId });
      await AuditLog.deleteMany({ resourceId: String(employeeId) });
    }
    const userIds = [
      admin?.user?._id,
      operator?.user?._id,
      ...createdUserIds,
    ].filter(Boolean);
    if (userIds.length > 0) {
      await MfaChallenge.deleteMany({ userId: { $in: userIds } });
      await RefreshToken.deleteMany({ userId: { $in: userIds } });
      await AuditLog.deleteMany({ actorId: { $in: userIds } });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await close(server);
    env.mfaChallengeSecret = previousMfaChallengeSecret;
    env.employeeDataViewSecret = previousEmployeeDataViewSecret;
    env.kms.provider = previousKmsProvider;
    env.whatsapp.mockMode = previousWhatsAppMockMode;
    await disconnectDB();
  });

  it("denies non-admin and revoked-session access before KMS, and audits authorized employee workflows", async () => {
    const authorizedHeaders = {
      Authorization: `Bearer ${admin.accessToken}`,
      "X-Employee-View-Secret": employeeViewSecret,
    };
    const operatorHeaders = {
      Authorization: `Bearer ${operator.accessToken}`,
      "X-Employee-View-Secret": employeeViewSecret,
    };

    assert.equal(
      (await fetch(`${baseUrl}/employees/${employeeId}`)).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/employees/${employeeId}`, {
          headers: operatorHeaders,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/employees`, {
          headers: operatorHeaders,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/employees/${employeeId}`, {
          method: "PUT",
          headers: {
            ...operatorHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ Department: "Changed" }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/documents/download/employee/${employeeId}`, {
          method: "POST",
          headers: operatorHeaders,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/whatsapp/send`, {
          method: "POST",
          headers: {
            ...operatorHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ documentId, recipientPhone: "+15551234567" }),
        })
      ).status,
      403
    );
    assert.equal(kmsDecryptCalls, 0);

    const withoutViewSecret = await fetch(
      `${baseUrl}/employees/${employeeId}`,
      { headers: { Authorization: authorizedHeaders.Authorization } }
    );
    assert.equal(withoutViewSecret.status, 403);
    assert.equal(kmsDecryptCalls, 0);

    const detailResponse = await fetch(`${baseUrl}/employees/${employeeId}`, {
      headers: authorizedHeaders,
    });
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.data.employee.Full_Name, employeeData.Full_Name);
    assert.equal(kmsDecryptCalls, 1);

    const listResponse = await fetch(`${baseUrl}/employees?limit=1`, {
      headers: { Authorization: authorizedHeaders.Authorization },
    });
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json();
    assert.equal(list.data.employees[0].Employee_ID, employeeData.Employee_ID);
    assert.equal(list.data.employees[0].Full_Name, undefined);
    assert.equal(kmsDecryptCalls, 2);

    const invalidRecipient = await fetch(`${baseUrl}/whatsapp/send`, {
      method: "POST",
      headers: {
        ...authorizedHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ documentId, recipientPhone: "not-a-phone" }),
    });
    assert.equal(invalidRecipient.status, 400);
    const missingRecipient = await fetch(`${baseUrl}/whatsapp/send`, {
      method: "POST",
      headers: {
        ...authorizedHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ documentId }),
    });
    assert.equal(missingRecipient.status, 400);
    assert.equal(kmsDecryptCalls, 2);

    const auditEntries = await AuditLog.find({
      resourceId: String(employeeId),
      action: {
        $in: [
          "EMPLOYEE_DECRYPTION_ATTEMPT",
          "EMPLOYEE_DECRYPTION",
          "EMPLOYEE_DETAIL_DECRYPT_ATTEMPT",
        ],
      },
    }).lean();
    assert.ok(
      auditEntries.some(
        (entry) => entry.action === "EMPLOYEE_DECRYPTION_ATTEMPT"
      )
    );
    assert.ok(
      auditEntries.some(
        (entry) =>
          entry.action === "EMPLOYEE_DECRYPTION" && entry.status === "success"
      )
    );
    assert.doesNotMatch(
      JSON.stringify(auditEntries),
      /Security Test Employee|100000|123456789/u
    );

    const deliveryResponse = await fetch(`${baseUrl}/whatsapp/send`, {
      method: "POST",
      headers: {
        ...authorizedHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        documentId,
        recipientPhone: "+15551234567",
      }),
    });
    const deliveryResult = await deliveryResponse.json();
    assert.equal(
      deliveryResponse.status,
      201,
      JSON.stringify(deliveryResult)
    );
    assert.equal(kmsDecryptCalls, 3);
    const delivery = await WhatsAppDelivery.findOne({ documentId }).lean();
    assert.equal(delivery.employeeId.toString(), employeeId.toString());
    assert.equal(delivery.recipientPhone, null);
    assert.ok(delivery.recipientPhoneHash);
    assert.equal(delivery.recipientPhoneLast4, "4567");

    const failedUnlockStatuses = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const failedUnlock = await fetch(
        `${baseUrl}/employees/${employeeId}`,
        { headers: { Authorization: authorizedHeaders.Authorization } }
      );
      failedUnlockStatuses.push(failedUnlock.status);
      if (attempt === 7) {
        assert.ok(Number(failedUnlock.headers.get("retry-after")) > 0);
      }
    }
    assert.deepEqual(failedUnlockStatuses, [
      403,
      403,
      403,
      403,
      403,
      403,
      403,
      429,
    ]);
    assert.equal(kmsDecryptCalls, 3);

    const roleInjectionResponse = await fetch(`${baseUrl}/users`, {
      method: "POST",
      headers: {
        ...authorizedHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Role Injection",
        email: "role-injection@example.test",
        password: "Test-Password-123!",
        role: "admin",
      }),
    });
    assert.equal(roleInjectionResponse.status, 400);

    const createdUserResponse = await fetch(`${baseUrl}/users`, {
      method: "POST",
      headers: {
        ...authorizedHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Default Operator",
        email: "default-operator@example.test",
        password: "Test-Password-123!",
      }),
    });
    assert.equal(createdUserResponse.status, 201);
    const createdUser = await createdUserResponse.json();
    createdUserIds.push(createdUser.data.user._id);
    assert.equal(createdUser.data.user.role, "operator");

    const sessionId = verifyAccessToken(admin.accessToken).sid;
    await RefreshToken.updateOne(
      { _id: sessionId },
      { $set: { revokedAt: new Date() } }
    );
    const revokedResponse = await fetch(`${baseUrl}/employees/${employeeId}`, {
      headers: authorizedHeaders,
    });
    assert.equal(revokedResponse.status, 401);
    assert.equal(kmsDecryptCalls, 3);
  });
});
