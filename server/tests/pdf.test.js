import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import {
  encryptPdfAes256Rev6,
  generateCustomerPdfBuffer,
  resolveDocumentPassword,
  resolveEmployeePdfPassword,
} from "../src/services/pdf/pdfService.js";

const execFileAsync = promisify(execFile);

describe("PDF Service", () => {
  it("generates a valid PDF buffer in memory", async () => {
    const pdfBuffer = await generateCustomerPdfBuffer(
      {
        customerCode: "CUST-TEST1",
        fullName: "Jane Doe",
        email: "jane@example.com",
        phone: "+15551234567",
        company: "Acme Corp",
      },
      {
        nationalId: "123-45-6789",
        dateOfBirth: "1990-05-20",
        address: "100 Main St",
        bankAccount: "US1234",
      }
    );

    assert.ok(Buffer.isBuffer(pdfBuffer));
    assert.equal(pdfBuffer.subarray(0, 5).toString("utf8"), "%PDF-");
  });

  it("rejects undecided password policy", () => {
    assert.throws(
      () => resolveDocumentPassword("undecided", {}, {}),
      /undecided/i
    );
  });

  it("derives customer_dob_phone password without logging it", () => {
    const pw = resolveDocumentPassword(
      "customer_dob_phone",
      { phone: "+15551234567" },
      { dateOfBirth: "1990-05-20" }
    );
    assert.equal(pw, "19900520-4567");
  });

  it("derives phone5_name5 for customer and employee PDFs", () => {
    const customerPassword = resolveDocumentPassword(
      "phone5_name5",
      { fullName: "Jane Doe", phone: "+1 (415) 555-0199" },
      {}
    );
    const employeePassword = resolveEmployeePdfPassword(
      { Full_Name: "Jane Doe", Phone_Number: "+1 (415) 555-0199" },
      "phone5_name5"
    );

    assert.equal(customerPassword, "50199-JANED");
    assert.equal(employeePassword, "50199-JANED");
  });

  it("encrypts PDF with AES-256 Revision 6 (/V 5 /R 6) and verifies password", async () => {
    const rawPdf = await generateCustomerPdfBuffer(
      {
        customerCode: "CUST-R6",
        fullName: "Jane Doe",
        email: "jane@example.com",
        phone: "+15551234567",
        company: "Acme Corp",
      },
      {
        nationalId: "123-45-6789",
        dateOfBirth: "1990-05-20",
        address: "100 Main St",
      }
    );

    const password = "CorrectPassword!23";
    const encryptedPdf = await encryptPdfAes256Rev6(rawPdf, password);
    assert.ok(encryptedPdf.includes("/R 6"), "Expected PDF Revision 6 (/R 6)");
    assert.ok(encryptedPdf.includes("/V 5"), "Expected PDF Security Handler /V 5");

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sdp-verify-"));
    const encPath = path.join(tempDir, "enc.pdf");
    const decPath = path.join(tempDir, "dec.pdf");
    const qpdfBin =
      process.env.QPDF_PATH ||
      (process.platform === "win32"
        ? "C:\\Program Files\\qpdf\\bin\\qpdf.exe"
        : "qpdf");

    try {
      await fs.writeFile(encPath, encryptedPdf);

      // Correct password succeeds
      await execFileAsync(qpdfBin, [
        `--password=${password}`,
        "--decrypt",
        encPath,
        decPath,
      ]);

      // Wrong password fails
      await assert.rejects(() =>
        execFileAsync(qpdfBin, [
          "--password=WrongPassword",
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
