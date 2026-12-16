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
import { User } from "../src/models/User.js";
import { encryptCustomerPayload } from "../src/services/encryption/envelopeEncryptionService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { hashPassword } from "../src/utils/password.js";
import { WhatsAppDelivery } from "../src/models/WhatsAppDelivery.js";
import { WhatsAppProfileRequest } from "../src/models/WhatsAppProfileRequest.js";

const originalEnv = {};
const testSecret = "whatsapp-profile-flow-test-secret";
const senderPhone = "14155550199";
const employeeProfile = {
  Employee_ID: "EMP-WA-TEST",
  Full_Name: "Synthetic WhatsApp Employee",
  Work_Email: "employee@example.test",
  Phone_Number: `+${senderPhone}`,
  Department: "Testing",
  Designation: "Engineer",
};
let server;
let baseUrl;
let employee;
let provisioner;
let employeeUser;
let deviceId;
let messageId;

function createP256Key() {
  const { publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  return {
    publicKeyPem,
    fingerprint: crypto
      .createHash("sha256")
      .update(
        Buffer.from(
          publicKeyPem
            .replace("-----BEGIN PUBLIC KEY-----", "")
            .replace("-----END PUBLIC KEY-----", "")
            .replace(/[\r\n]/gu, ""),
          "base64"
        )
      )
      .digest("hex"),
  };
}

async function postWebhook(payload, signature) {
  return fetch(`${baseUrl}/whatsapp/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": signature,
    },
    body: payload,
  });
}

function signPayload(payload) {
  return `sha256=${crypto
    .createHmac("sha256", testSecret)
    .update(payload)
    .digest("hex")}`;
}

describe("WhatsApp PROFILE webhook", () => {
  before(async () => {
    await connectDB();
    originalEnv.kmsProvider = env.kms.provider;
    originalEnv.localKekHex = env.kms.localKekHex;
    originalEnv.localKekId = env.kms.localKekId;
    originalEnv.appSecret = env.whatsapp.appSecret;
    originalEnv.mockMode = env.whatsapp.mockMode;
    env.kms.provider = "local";
    env.kms.localKekHex = "66".repeat(32);
    env.kms.localKekId = "whatsapp-profile-test-kek";
    env.whatsapp.appSecret = testSecret;
    env.whatsapp.mockMode = true;

    const suffix = crypto.randomUUID();
    provisioner = await User.create({
      name: "PROFILE Test Provisioner",
      email: `profile-provisioner-${suffix}@example.test`,
      passwordHash: await hashPassword("ProvisionerTest!123"),
      role: "operator",
    });
    const employeeIdHash = computeLookupHash(employeeProfile.Employee_ID);
    const aadContext = `employee:${employeeIdHash}`;
    const encryptedData = await encryptCustomerPayload(
      employeeProfile,
      aadContext
    );
    employee = await Employee.create({
      employeeIdHash,
      workEmailHash: computeLookupHash(employeeProfile.Work_Email),
      phoneNumberHash: computeLookupHash(senderPhone),
      departmentHash: computeLookupHash(employeeProfile.Department),
      employmentStatus: "active",
      encryptedData,
      createdBy: provisioner._id,
    });
    employeeUser = await User.create({
      name: "PROFILE Test Employee",
      email: `profile-employee-${suffix}@example.test`,
      passwordHash: await hashPassword("EmployeeTest!123"),
      role: "employee",
      employeeId: employee._id,
    });
    deviceId = `profile-device-${suffix}`;
    const key = createP256Key();
    await EmployeeDevice.create({
      employeeId: employee._id,
      deviceId,
      status: "active",
      keyVersions: [
        {
          keyId: `profile-key-${suffix}`,
          keyVersion: 1,
          publicKeyPem: key.publicKeyPem,
          keyFingerprint: key.fingerprint,
          algorithm: "DHKEM(P-256,HKDF-SHA256)",
          curve: "P-256",
          status: "active",
        },
      ],
      createdBy: provisioner._id,
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (messageId) {
      const request = await WhatsAppProfileRequest.findOne({ messageId }).lean();
      if (request?._id) {
        await AuditLog.deleteMany({
          resourceId: request._id.toString(),
        });
        await WhatsAppDelivery.deleteMany({ profileRequestId: request._id });
      }
      await WhatsAppProfileRequest.deleteMany({ messageId });
    }
    if (deviceId) await EmployeeDevice.deleteMany({ deviceId });
    if (employee?._id) await Employee.deleteOne({ _id: employee._id });
    if (employeeUser?._id || provisioner?._id) {
      await User.deleteMany({
        _id: { $in: [employeeUser?._id, provisioner?._id].filter(Boolean) },
      });
    }
    env.kms.provider = originalEnv.kmsProvider;
    env.kms.localKekHex = originalEnv.localKekHex;
    env.kms.localKekId = originalEnv.localKekId;
    env.whatsapp.appSecret = originalEnv.appSecret;
    env.whatsapp.mockMode = originalEnv.mockMode;
    await disconnectDB();
  });

  it("authenticates raw bytes, delivers one encrypted carrier, and deduplicates message IDs", async () => {
    messageId = `wamid.profile.${crypto.randomUUID()}`;
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: messageId,
                    from: senderPhone,
                    type: "text",
                    text: { body: " PROFILE " },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const rawPayload = JSON.stringify(body);

    const invalidSignature = await postWebhook(
      `${rawPayload} `,
      signPayload(rawPayload)
    );
    assert.equal(invalidSignature.status, 401);

    const first = await postWebhook(rawPayload, signPayload(rawPayload));
    assert.equal(first.status, 200);
    const request = await WhatsAppProfileRequest.findOne({ messageId }).lean();
    assert.equal(request.status, "sent");
    assert.equal(request.employeeId.toString(), employee._id.toString());
    assert.equal(request.deviceId, deviceId);

    const delivery = await WhatsAppDelivery.findOne({
      profileRequestId: request._id,
    }).lean();
    assert.equal(delivery.status, "sent");
    assert.equal(delivery.deliveryType, "employee_profile");
    assert.equal(delivery.documentId, null);
    assert.equal(delivery.recipientPhone, null);
    assert.equal(
      delivery.recipientPhoneHash,
      computeLookupHash(senderPhone)
    );

    const duplicate = await postWebhook(rawPayload, signPayload(rawPayload));
    assert.equal(duplicate.status, 200);
    assert.equal(
      await WhatsAppDelivery.countDocuments({ profileRequestId: request._id }),
      1
    );
  });
});
