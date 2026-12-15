import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Customer } from "../src/models/Customer.js";
import { EncryptedCustomerData } from "../src/models/EncryptedCustomerData.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

let server;
let baseUrl;
let accessToken;
let createdCustomerId;
let testUserId;

const TEST_SENSITIVE = {
  nationalId: "TEST-NID-998877",
  dateOfBirth: "1992-04-15",
  address: "999 Test Verification Blvd",
  bankAccount: "TEST-IBAN-0001",
  notes: "Automated CRUD & security test",
};

const UPDATED_SENSITIVE = {
  nationalId: "TEST-NID-998877",
  dateOfBirth: "1992-04-15",
  address: "1000 Updated Test Ave",
  bankAccount: "TEST-IBAN-0002",
  notes: "Updated automated test",
};

describe("Customer CRUD & Encryption Security Integration", () => {
  before(async () => {
    await connectDB();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}/api`;
    const admin = await createEnrolledAdmin(baseUrl);
    testUserId = admin.user._id;
    accessToken = admin.accessToken;
    assert.ok(accessToken);
  });

  after(async () => {
    if (createdCustomerId) {
      await EncryptedCustomerData.deleteMany({ customerId: createdCustomerId });
      await Customer.deleteOne({ _id: createdCustomerId });
      await AuditLog.deleteMany({ resourceId: createdCustomerId });
    }
    if (testUserId) {
      await MfaChallenge.deleteMany({ userId: testUserId });
      await RefreshToken.deleteMany({ userId: testUserId });
      await User.deleteOne({ _id: testUserId });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDB();
  });

  it("1. Creates a test customer through POST /api/customers", async () => {
    const res = await fetch(`${baseUrl}/customers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        fullName: "Test CRUD Customer",
        email: "test.crud@example.com",
        phone: "+15550009999",
        company: "Test Corp",
        sensitive: TEST_SENSITIVE,
      }),
    });
    const json = await res.json();
    assert.equal(res.status, 201);
    createdCustomerId = json.data.customer._id;
    assert.ok(createdCustomerId);
    assert.equal(json.data.customer.status, "active");
  });

  it("2. Confirms customer is saved in MongoDB with ciphertext & wrapped DEK (no plaintext)", async () => {
    const customerDoc = await Customer.findById(createdCustomerId).lean();
    assert.ok(customerDoc);
    assert.equal(customerDoc.fullName, "Test CRUD Customer");
    assert.equal(customerDoc.nationalId, undefined);

    const encDoc = await EncryptedCustomerData.findOne({
      customerId: createdCustomerId,
    }).lean();
    assert.ok(encDoc);
    assert.equal(encDoc.algorithm, "aes-256-gcm");
    assert.ok(encDoc.ciphertext);
    assert.ok(encDoc.nonce);
    assert.ok(encDoc.authTag);
    assert.ok(encDoc.wrappedDek);
    assert.ok(encDoc.keyId);
    assert.equal(encDoc.aadContext, `customer:${createdCustomerId}`);

    const serialized = JSON.stringify(encDoc);
    assert.equal(serialized.includes(TEST_SENSITIVE.nationalId), false);
    assert.equal(serialized.includes(TEST_SENSITIVE.address), false);
    assert.equal(serialized.includes(TEST_SENSITIVE.bankAccount), false);
  });

  it("3. Retrieves customer metadata and authorized decrypted data via GET /api/customers/:id", async () => {
    const res = await fetch(
      `${baseUrl}/customers/${createdCustomerId}?decrypt=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.customer.fullName, "Test CRUD Customer");
    assert.equal(json.data.sensitive.nationalId, TEST_SENSITIVE.nationalId);
    assert.equal(json.data.sensitive.address, TEST_SENSITIVE.address);
  });

  it("4. Updates customer metadata and re-encrypts sensitive details via PUT /api/customers/:id", async () => {
    const res = await fetch(`${baseUrl}/customers/${createdCustomerId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        company: "Updated Test Corp",
        sensitive: UPDATED_SENSITIVE,
      }),
    });
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.customer.company, "Updated Test Corp");
  });

  it("5. Verifies updated details through GET /api/customers/:id?decrypt=true", async () => {
    const res = await fetch(
      `${baseUrl}/customers/${createdCustomerId}?decrypt=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.customer.company, "Updated Test Corp");
    assert.equal(json.data.sensitive.address, UPDATED_SENSITIVE.address);
    assert.equal(json.data.sensitive.bankAccount, UPDATED_SENSITIVE.bankAccount);
  });

  it("6. Archives the test customer via DELETE /api/customers/:id", async () => {
    const res = await fetch(`${baseUrl}/customers/${createdCustomerId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.customer.status, "archived");
  });

  it("7. Confirms final archived state in MongoDB", async () => {
    const customerDoc = await Customer.findById(createdCustomerId).lean();
    assert.ok(customerDoc);
    assert.equal(customerDoc.status, "archived");
    assert.ok(customerDoc.archivedAt);
  });
});
