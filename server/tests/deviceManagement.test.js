import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Employee } from "../src/models/Employee.js";
import { EmployeeDevice } from "../src/models/EmployeeDevice.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { hashToken, signAccessToken } from "../src/utils/jwt.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { hashPassword } from "../src/utils/password.js";

const employeePassword = "EmployeeTest!123";
let server;
let baseUrl;
let employee;
let employeeUser;
let adminUser;
let provisionerUser;
let employeeAccessToken;
let adminAccessToken;
let deviceId;
let rotatedDeviceId;

function createP256PublicKey() {
  const { publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  return publicKey.export({ type: "spki", format: "pem" });
}

async function postJson(path, token, body) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("Employee device registration and key management", () => {
  before(async () => {
    await connectDB();

    const suffix = crypto.randomUUID();
    provisionerUser = await User.create({
      name: "Device Test Provisioner",
      email: `provisioner-${suffix}@example.test`,
      passwordHash: await hashPassword("ProvisionerTest!123"),
      role: "operator",
    });

    employee = await Employee.create({
      employeeIdHash: computeLookupHash(`EMP-${suffix}`),
      workEmailHash: computeLookupHash(`employee-${suffix}@example.test`),
      departmentHash: computeLookupHash("test"),
      employmentStatus: "active",
      encryptedData: {
        ciphertext: "test-ciphertext",
        nonce: "AAAAAAAAAAAAAAAA",
        authTag: "AAAAAAAAAAAAAAAAAAAAAA==",
        algorithm: "aes-256-gcm",
        keyId: "test-key",
        keyVersion: 1,
        wrappedDek: "test-wrapped-dek",
        aadContext: `employee:${suffix}`,
      },
      createdBy: provisionerUser._id,
    });
    employeeUser = await User.create({
      name: "Device Test Employee",
      email: `employee-${suffix}@example.test`,
      passwordHash: await hashPassword(employeePassword),
      role: "employee",
      employeeId: employee._id,
    });
    adminUser = await User.create({
      name: "Device Test Admin",
      email: `admin-${suffix}@example.test`,
      passwordHash: await hashPassword("AdminTest!123"),
      role: "admin",
      mfaEnabled: true,
    });

    const refreshSession = await RefreshToken.create({
      userId: adminUser._id,
      tokenHash: hashToken(crypto.randomUUID()),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    adminAccessToken = signAccessToken(adminUser, refreshSession._id);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: employeeUser.email,
        password: employeePassword,
      }),
    });
    assert.equal(loginRes.status, 200);
    employeeAccessToken = (await loginRes.json()).data.accessToken;
    deviceId = `device-${suffix}`;
    rotatedDeviceId = `${deviceId}-rotate`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    const deviceIds = [deviceId, rotatedDeviceId].filter(Boolean);
    if (deviceIds.length) {
      await EmployeeDevice.deleteMany({ deviceId: { $in: deviceIds } });
    }
    const userIds = [
      employeeUser?._id,
      adminUser?._id,
      provisionerUser?._id,
    ].filter(Boolean);
    if (userIds.length) {
      await RefreshToken.deleteMany({ userId: { $in: userIds } });
      await AuditLog.deleteMany({ actorId: { $in: userIds } });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    if (employee?._id) await Employee.deleteOne({ _id: employee._id });
    await disconnectDB();
  });

  it("registers only valid P-256 keys and rejects duplicate device IDs", async () => {
    const invalidKey = crypto.generateKeyPairSync("ec", {
      namedCurve: "secp384r1",
    }).publicKey.export({ type: "spki", format: "pem" });
    const invalid = await postJson("/devices/register", employeeAccessToken, {
      deviceId,
      publicKeyPem: invalidKey,
    });
    assert.equal(invalid.status, 400);

    const publicKeyPem = createP256PublicKey();
    const response = await postJson("/devices/register", employeeAccessToken, {
      deviceId,
      publicKeyPem,
    });
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(result.data.device.keyVersions[0].publicKeyPem, publicKeyPem);
    assert.equal(result.data.device.keyVersions[0].keyVersion, 1);
    assert.ok(result.data.device.keyVersions[0].keyId);

    const duplicate = await postJson(
      "/devices/register",
      employeeAccessToken,
      { deviceId, publicKeyPem }
    );
    assert.equal(duplicate.status, 409);
  });

  it("rotates keys, enforces ownership, and lets an admin revoke the device", async () => {
    const registered = await postJson("/devices/register", employeeAccessToken, {
      deviceId: rotatedDeviceId,
      publicKeyPem: createP256PublicKey(),
    });
    assert.equal(registered.status, 201);

    const rotated = await postJson(
      `/devices/${rotatedDeviceId}/rotate-key`,
      employeeAccessToken,
      { publicKeyPem: createP256PublicKey() }
    );
    const rotatedJson = await rotated.json();
    assert.equal(rotated.status, 201);
    assert.equal(rotatedJson.data.device.keyVersions.length, 2);
    assert.equal(rotatedJson.data.device.keyVersions[0].status, "superseded");
    assert.equal(rotatedJson.data.device.keyVersions[1].keyVersion, 2);

    const keys = await fetch(
      `${baseUrl}/employees/${employee._id}/public-keys`,
      { headers: { Authorization: `Bearer ${employeeAccessToken}` } }
    );
    const keysJson = await keys.json();
    assert.equal(keys.status, 200);
    const rotatedKey = keysJson.data.publicKeys.find(
      (k) => k.deviceId === rotatedDeviceId
    );
    assert.ok(rotatedKey);
    assert.equal(rotatedKey.keyVersion, 2);

    const forbiddenRevoke = await postJson(
      `/devices/${rotatedDeviceId}/revoke`,
      employeeAccessToken,
      {}
    );
    assert.equal(forbiddenRevoke.status, 403);

    const revoked = await postJson(
      `/devices/${rotatedDeviceId}/revoke`,
      adminAccessToken,
      {}
    );
    const revokedJson = await revoked.json();
    assert.equal(revoked.status, 200);
    assert.equal(revokedJson.data.device.status, "revoked");
    assert.ok(
      revokedJson.data.device.keyVersions.every(
        (key) => key.status === "revoked"
      )
    );

    const noActiveKeys = await fetch(
      `${baseUrl}/employees/${employee._id}/public-keys`,
      { headers: { Authorization: `Bearer ${employeeAccessToken}` } }
    );
    const afterRevokeJson = await noActiveKeys.json();
    assert.equal(
      afterRevokeJson.data.publicKeys.some((k) => k.deviceId === rotatedDeviceId),
      false
    );

    const rotateRevoked = await postJson(
      `/devices/${rotatedDeviceId}/rotate-key`,
      employeeAccessToken,
      { publicKeyPem: createP256PublicKey() }
    );
    assert.equal(rotateRevoked.status, 409);
  });

  it("does not allow employee accounts to read another employee's keys", async () => {
    const response = await fetch(
      `${baseUrl}/employees/507f1f77bcf86cd799439011/public-keys`,
      { headers: { Authorization: `Bearer ${employeeAccessToken}` } }
    );
    assert.equal(response.status, 404);
  });
});
