import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { ApplicationSettings } from "../src/models/ApplicationSettings.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Customer } from "../src/models/Customer.js";
import { Document } from "../src/models/Document.js";
import { EncryptedCustomerData } from "../src/models/EncryptedCustomerData.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

const execFileAsync = promisify(execFile);

let server;
let baseUrl;
let accessToken;
let customerId;
let testUserId;
let prevPolicy;
let admin;

describe("Manual Encrypted PDF Download Integration", () => {
  before(async () => {
    await connectDB();
    const settings = await ApplicationSettings.findOne({ key: "global" }).lean();
    prevPolicy = settings?.pdfPasswordPolicy || "undecided";
    await ApplicationSettings.findOneAndUpdate(
      { key: "global" },
      { pdfPasswordPolicy: "customer_dob_phone" },
      { upsert: true }
    );

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    admin = await createEnrolledAdmin(baseUrl);
    testUserId = admin.user._id;
    accessToken = admin.accessToken;

    const custRes = await fetch(`${baseUrl}/customers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        fullName: "PDF Download Test User",
        email: "pdf.test@example.com",
        phone: "+15551234567",
        company: "PDF Test Co",
        sensitive: {
          nationalId: "PDF-NID-001",
          dateOfBirth: "1991-08-22",
          address: "42 PDF Test Way",
        },
      }),
    });
    const custJson = await custRes.json();
    customerId = custJson.data.customer._id;
  });

  after(async () => {
    await ApplicationSettings.findOneAndUpdate(
      { key: "global" },
      { pdfPasswordPolicy: prevPolicy }
    );
    if (customerId) {
      await Document.deleteMany({ customerId });
      await EncryptedCustomerData.deleteMany({ customerId });
      await Customer.deleteOne({ _id: customerId });
      await AuditLog.deleteMany({ resourceId: customerId });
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

  it("rejects unauthenticated PDF download requests", async () => {
    const res = await fetch(`${baseUrl}/documents/download/${customerId}`, {
      method: "POST",
    });
    assert.equal(res.status, 401);
  });

  it("saves a new PDF password pattern for subsequent downloads", async () => {
    const response = await fetch(`${baseUrl}/settings`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ pdfPasswordPolicy: "phone5_name5" }),
    });
    assert.equal(response.status, 200);
    assert.equal(
      (await response.json()).data.settings.pdfPasswordPolicy,
      "phone5_name5"
    );
  });

  it("uses the current pattern on the next PDF download", async () => {
    const res = await fetch(`${baseUrl}/documents/download/${customerId}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    assert.ok(
      (res.headers.get("content-disposition") || "").includes("attachment; filename=")
    );

    const pdfBuf = Buffer.from(await res.arrayBuffer());
    assert.ok(pdfBuf.includes("/R 6"));
    assert.ok(pdfBuf.includes("/V 5"));

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sdp-dl-"));
    const encPath = path.join(tempDir, "dl.pdf");
    const decPath = path.join(tempDir, "dec.pdf");
    const qpdfBin =
      process.env.QPDF_PATH ||
      (process.platform === "win32"
        ? "C:\\Program Files\\qpdf\\bin\\qpdf.exe"
        : "qpdf");

    try {
      await fs.writeFile(encPath, pdfBuf);
      await execFileAsync(qpdfBin, [
        "--password=34567-PDFDO",
        "--decrypt",
        encPath,
        decPath,
      ]);
      await assert.rejects(() =>
        execFileAsync(qpdfBin, [
          "--password=19910822-4567",
          "--decrypt",
          encPath,
          decPath,
        ])
      );
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
