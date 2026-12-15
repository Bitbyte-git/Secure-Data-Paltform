import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import ExcelJS from "exceljs";
import app from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Employee } from "../src/models/Employee.js";
import { EmployeeImportBatch } from "../src/models/EmployeeImportBatch.js";
import { MfaChallenge } from "../src/models/MfaChallenge.js";
import { RefreshToken } from "../src/models/RefreshToken.js";
import { User } from "../src/models/User.js";
import {
  EXPECTED_HEADERS,
  parseAndValidateEmployeeExcel,
} from "../src/services/employees/excelParserService.js";
import { computeLookupHash } from "../src/utils/lookupHash.js";
import { createEnrolledAdmin } from "./helpers/adminMfa.js";

let server;
let baseUrl;
let accessToken;
let testAdminId;
let previousEmployeeDataViewSecret;
let previousMfaChallengeSecret;
let createdEmployeeId = null;
const createdEmployeeHashes = [];
let createdBatchId = null;
const TEST_EMPLOYEE_VIEW_SECRET = "test-only-employee-view-secret";

async function buildWorkbookBuffer(sheetName, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("Employee Excel Import & AWS KMS Encryption", () => {
  before(async () => {
    previousEmployeeDataViewSecret = env.employeeDataViewSecret;
    previousMfaChallengeSecret = env.mfaChallengeSecret;
    env.employeeDataViewSecret = TEST_EMPLOYEE_VIEW_SECRET;
    await connectDB();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const adminSession = await createEnrolledAdmin(baseUrl);
    accessToken = adminSession.accessToken;
    testAdminId = adminSession.user._id;
  });

  after(async () => {
    if (createdEmployeeHashes.length > 0) {
      await Employee.deleteMany({
        employeeIdHash: { $in: createdEmployeeHashes },
      });
    }
    if (createdBatchId) {
      await EmployeeImportBatch.deleteOne({ batchId: createdBatchId });
      await AuditLog.deleteMany({ resourceId: createdBatchId });
    }
    if (testAdminId) {
      await MfaChallenge.deleteMany({ userId: testAdminId });
      await RefreshToken.deleteMany({ userId: testAdminId });
      await AuditLog.deleteMany({ resourceId: String(testAdminId) });
      await User.deleteOne({ _id: testAdminId });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    env.employeeDataViewSecret = previousEmployeeDataViewSecret;
    env.mfaChallengeSecret = previousMfaChallengeSecret;
    await disconnectDB();
  });

  it("rejects missing worksheet", async () => {
    const buf = await buildWorkbookBuffer("WrongSheet", [EXPECTED_HEADERS]);
    await assert.rejects(
      () => parseAndValidateEmployeeExcel(buf),
      /Missing required worksheet: Employees/
    );
  });

  it("rejects missing required columns", async () => {
    const buf = await buildWorkbookBuffer("Employees", [
      ["Employee_ID", "Full_Name"],
      ["EMP-1", "Alice"],
    ]);
    await assert.rejects(
      () => parseAndValidateEmployeeExcel(buf),
      /Missing required columns/
    );
  });

  it("rejects formula-containing cells", async () => {
    const row = EXPECTED_HEADERS.map((h) => {
      if (h === "Employee_ID") return "EMP-F1";
      if (h === "Full_Name") return { formula: "1+1" };
      if (h === "Work_Email") return "f1@example.com";
      if (h === "Department") return "Eng";
      if (h === "Designation") return "Dev";
      if (h === "Date_of_Joining") return "2024-01-10";
      return "";
    });
    const buf = await buildWorkbookBuffer("Employees", [EXPECTED_HEADERS, row]);
    const res = await parseAndValidateEmployeeExcel(buf);
    assert.equal(res.invalidRows, 1);
    assert.match(res.errors[0].error, /Formula cells are not permitted/);
  });

  it("detects duplicate Employee_ID and Work_Email in file", async () => {
    const makeRow = (id, email) =>
      EXPECTED_HEADERS.map((h) => {
        if (h === "Employee_ID") return id;
        if (h === "Full_Name") return "Dup User";
        if (h === "Work_Email") return email;
        if (h === "Department") return "Eng";
        if (h === "Designation") return "Dev";
        if (h === "Date_of_Joining") return "2024-01-10";
        return "";
      });
    const buf = await buildWorkbookBuffer("Employees", [
      EXPECTED_HEADERS,
      makeRow("EMP-DUP1", "dup1@example.com"),
      makeRow("EMP-DUP1", "dup1@example.com"),
    ]);
    const res = await parseAndValidateEmployeeExcel(buf);
    assert.equal(res.validRows, 1);
    assert.equal(res.duplicateRows, 1);
  });

  it("rejects unauthenticated preview upload", async () => {
    const res = await fetch(`${baseUrl}/employees/import/preview`, {
      method: "POST",
    });
    assert.equal(res.status, 401);
  });

  it("previews without persisting, then confirms with AWS KMS encryption and idempotency", async () => {
    const empId = `EMP-TEST-${Date.now()}`;
    const email = `emp.${Date.now()}@example.com`;
    createdEmployeeHashes.push(computeLookupHash(empId));

    const row = EXPECTED_HEADERS.map((h) => {
      if (h === "Employee_ID") return empId;
      if (h === "Full_Name") return "Test Employee";
      if (h === "Work_Email") return email;
      if (h === "Department") return "Security";
      if (h === "Designation") return "Engineer";
      if (h === "Date_of_Joining") return "2025-01-15";
      if (h === "Salary_INR") return "1200000";
      if (h === "PAN_Number") return "ABCDE1234F";
      return "";
    });
    const buf = await buildWorkbookBuffer("Employees", [EXPECTED_HEADERS, row]);

    const form = new FormData();
    form.append(
      "file",
      new Blob([buf], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      "employees.xlsx"
    );

    const previewRes = await fetch(`${baseUrl}/employees/import/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    const previewJson = await previewRes.json();
    assert.equal(previewRes.status, 200);
    assert.equal(previewJson.data.readyToImport, true);
    createdBatchId = previewJson.data.batchId;

    // Confirm preview did NOT create Employee record
    const beforeConfirm = await Employee.findOne({
      employeeIdHash: computeLookupHash(empId),
    });
    assert.equal(beforeConfirm, null);

    // Confirm import
    const confirmRes = await fetch(`${baseUrl}/employees/import/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ batchId: createdBatchId }),
    });
    const confirmJson = await confirmRes.json();
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmJson.data.importedCount, 1);

    // Verify MongoDB has zero plaintext
    const empDoc = await Employee.findOne({
      employeeIdHash: computeLookupHash(empId),
    }).lean();
    assert.ok(empDoc);
    createdEmployeeId = empDoc._id.toString();
    const serialized = JSON.stringify(empDoc);
    assert.equal(serialized.includes("Test Employee"), false);
    assert.equal(serialized.includes("ABCDE1234F"), false);
    assert.equal(serialized.includes("1200000"), false);

    // Repeated confirm is idempotent
    const repeatRes = await fetch(`${baseUrl}/employees/import/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ batchId: createdBatchId }),
    });
    const repeatJson = await repeatRes.json();
    assert.equal(repeatRes.status, 200);
    assert.equal(repeatJson.data.alreadyConfirmed, true);

    const listRes = await fetch(
      `${baseUrl}/employees?search=${encodeURIComponent(empId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const listJson = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listJson.data.employees[0].Employee_ID, empId);
    assert.equal(JSON.stringify(listJson).includes("Test Employee"), false);
    assert.equal(JSON.stringify(listJson).includes(email), false);
    assert.equal(JSON.stringify(listJson).includes("employeeIdHash"), false);

    const lockedDetailRes = await fetch(
      `${baseUrl}/employees/${createdEmployeeId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    assert.equal(lockedDetailRes.status, 403);

    const lockedUpdateRes = await fetch(
      `${baseUrl}/employees/${createdEmployeeId}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ Department: "Updated" }),
      }
    );
    assert.equal(lockedUpdateRes.status, 403);

    const lockedPdfRes = await fetch(
      `${baseUrl}/documents/download/employee/${createdEmployeeId}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(lockedPdfRes.status, 403);

    const wrongSecretRes = await fetch(
      `${baseUrl}/employees/${createdEmployeeId}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-Employee-View-Secret": "wrong-test-secret",
        },
      }
    );
    assert.equal(wrongSecretRes.status, 403);

    const unlockedDetailRes = await fetch(
      `${baseUrl}/employees/${createdEmployeeId}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-Employee-View-Secret": TEST_EMPLOYEE_VIEW_SECRET,
        },
      }
    );
    const unlockedDetailJson = await unlockedDetailRes.json();
    assert.equal(unlockedDetailRes.status, 200);
    assert.equal(
      unlockedDetailJson.data.employee.Full_Name,
      "Test Employee"
    );
  });
});
