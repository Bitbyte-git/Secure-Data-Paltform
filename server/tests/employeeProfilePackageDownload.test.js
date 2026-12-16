import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Employee } from "../src/models/Employee.js";
import { EmployeeDevice } from "../src/models/EmployeeDevice.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { encryptCustomerPayload } from "../src/services/encryption/envelopeEncryptionService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { hashPassword } from "../src/utils/password.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

const employeePassword = "ProfileDownload-Test!123";
const employeeViewSecret = "profile-download-view-secret";
const employeeProfile = {
  Employee_ID: "EMP-PROFILE-DOWNLOAD",
  Full_Name: "Synthetic Download Employee",
  Work_Email: "profile-download@example.test",
  Phone_Number: "+12025550129",
  Department: "Testing",
  Designation: "Engineer",
  Date_of_Joining: "2025-01-15",
};
const previousEnv = {};
let server;
let baseUrl;
let admin;
let employee;
let employeeUser;
let deviceId;
let employeeAccessToken;

function createDevicePublicKey() {
  const { publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const encoded = publicKeyPem
    .replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "")
    .replace(/[\r\n]/gu, "");
  const keyFingerprint = crypto
    .createHash("sha256")
    .update(Buffer.from(encoded, "base64"))
    .digest("hex");
  return { publicKeyPem, keyFingerprint };
}

async function postJson(path, token, body, extraHeaders = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

describe("Employee profile package downloads", () => {
  before(async () => {
    previousEnv.kmsProvider = env.kms.provider;
    previousEnv.localKekHex = env.kms.localKekHex;
    previousEnv.localKekId = env.kms.localKekId;
    previousEnv.employeeDataViewSecret = env.employeeDataViewSecret;
    previousEnv.mfaChallengeSecret = env.mfaChallengeSecret;
    env.kms.provider = "local";
    env.kms.localKekHex = "39".repeat(32);
    env.kms.localKekId = "profile-download-test-kek";
    env.employeeDataViewSecret = employeeViewSecret;

    await connectDB();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    admin = await createEnrolledAdmin(baseUrl);

    const employeeIdHash = computeLookupHash(employeeProfile.Employee_ID);
    const aadContext = `employee:${employeeIdHash}`;
    const encryptedData = await encryptCustomerPayload(
      employeeProfile,
      aadContext
    );
    employee = await Employee.create({
      employeeIdHash,
      workEmailHash: computeLookupHash(employeeProfile.Work_Email),
      phoneNumberHash: computeLookupHash("12025550129"),
      departmentHash: computeLookupHash(employeeProfile.Department),
      employmentStatus: "active",
      encryptedData,
      createdBy: admin.user._id,
    });

    const suffix = crypto.randomUUID();
    employeeUser = await User.create({
      name: "Profile Download Employee",
      email: `profile-download-${suffix}@example.test`,
      passwordHash: await hashPassword(employeePassword),
      role: "employee",
      employeeId: employee._id,
    });
    deviceId = `profile-download-${suffix}`;
    const deviceKey = createDevicePublicKey();
    await EmployeeDevice.create({
      employeeId: employee._id,
      deviceId,
      status: "active",
      keyVersions: [
        {
          keyId: `profile-key-${suffix}`,
          keyVersion: 1,
          publicKeyPem: deviceKey.publicKeyPem,
          keyFingerprint: deviceKey.keyFingerprint,
          algorithm: "DHKEM(P-256,HKDF-SHA256)",
          curve: "P-256",
          status: "active",
        },
      ],
      createdBy: admin.user._id,
    });

    const login = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: employeeUser.email,
        password: employeePassword,
      }),
    });
    assert.equal(login.status, 200);
    employeeAccessToken = (await login.json()).data.accessToken;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (deviceId) await EmployeeDevice.deleteMany({ deviceId });
    if (employee?._id) {
      await Employee.deleteOne({ _id: employee._id });
      await AuditLog.deleteMany({ resourceId: String(employee._id) });
    }
    const userIds = [admin?.user?._id, employeeUser?._id].filter(Boolean);
    if (userIds.length > 0) {
      await MfaChallenge.deleteMany({ userId: { $in: userIds } });
      await RefreshToken.deleteMany({ userId: { $in: userIds } });
      await AuditLog.deleteMany({ actorId: { $in: userIds } });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    env.kms.provider = previousEnv.kmsProvider;
    env.kms.localKekHex = previousEnv.localKekHex;
    env.kms.localKekId = previousEnv.localKekId;
    env.employeeDataViewSecret = previousEnv.employeeDataViewSecret;
    env.mfaChallengeSecret = previousEnv.mfaChallengeSecret;
    await disconnectDB();
  });

  it("downloads a device-encrypted package from both admin panel and employee app", async () => {
    const appDenied = await postJson(
      "/employees/profile-package",
      admin.accessToken,
      { deviceId }
    );
    assert.equal(appDenied.status, 403);

    const employeeDownload = await postJson(
      "/employees/profile-package",
      employeeAccessToken,
      { deviceId }
    );
    assert.equal(employeeDownload.status, 200);
    assert.match(
      employeeDownload.headers.get("content-type"),
      /application\/pdf/u
    );
    const employeePdf = Buffer.from(await employeeDownload.arrayBuffer());
    assert.equal(employeePdf.subarray(0, 5).toString(), "%PDF-");
    assert.equal(employeePdf.includes(Buffer.from(employeeProfile.Full_Name)), false);

    const wrongDevice = await postJson(
      "/employees/profile-package",
      employeeAccessToken,
      { deviceId: `${deviceId}-other` }
    );
    assert.equal(wrongDevice.status, 404);

    const adminHeaders = {
      "X-Employee-View-Secret": employeeViewSecret,
    };
    const adminDownload = await postJson(
      `/employees/${employee._id}/profile-package`,
      admin.accessToken,
      {},
      adminHeaders
    );
    assert.equal(adminDownload.status, 200);
    const adminPdf = Buffer.from(await adminDownload.arrayBuffer());
    assert.equal(adminPdf.subarray(0, 5).toString(), "%PDF-");
    assert.equal(adminPdf.includes(Buffer.from(employeeProfile.Full_Name)), false);

    const audits = await AuditLog.find({
      resourceId: String(employee._id),
      action: {
        $in: [
          "EMPLOYEE_PROFILE_PACKAGE_DOWNLOADED",
          "EMPLOYEE_PROFILE_PACKAGE_ADMIN_DOWNLOADED",
        ],
      },
    })
      .sort({ createdAt: 1 })
      .lean();
    assert.deepEqual(
      audits.map((audit) => audit.action),
      [
        "EMPLOYEE_PROFILE_PACKAGE_DOWNLOADED",
        "EMPLOYEE_PROFILE_PACKAGE_ADMIN_DOWNLOADED",
      ]
    );
  });
});
