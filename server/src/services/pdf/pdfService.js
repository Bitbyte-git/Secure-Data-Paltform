import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import PDFDocument from "pdfkit";

const execFileAsync = promisify(execFile);

export class QpdfUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "QpdfUnavailableError";
    this.statusCode = 503;
  }
}

export function resolveDocumentPassword(policy, customer, sensitive, customPassword = null) {
  if (!policy || policy === "undecided") {
    throw new Error(
      "PDF password policy is undecided. An administrator must configure a policy in Settings before generating encrypted PDFs."
    );
  }

  if (policy === "per_document_random") {
    return crypto.randomBytes(12).toString("base64url");
  }

  if (policy === "customer_dob_phone") {
    const dob = (sensitive?.dateOfBirth || "").replaceAll("-", "");
    const phoneDigits = (customer?.phone || "").replace(/\D/g, "").slice(-4);
    if (!dob || !phoneDigits) {
      throw new Error("Customer DOB and phone are required for this password policy");
    }
    return `${dob}-${phoneDigits}`;
  }

  if (policy === "phone5_name5") {
    return resolvePhoneNamePassword(customer?.fullName, customer?.phone);
  }

  if (policy === "admin_template") {
    if (!customPassword || customPassword.length < 8) {
      throw new Error("A document password of at least 8 characters is required");
    }
    return customPassword;
  }

  throw new Error(`Unsupported PDF password policy: ${policy}`);
}

export function generateCustomerPdfBuffer(customer, sensitive) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text("Secure Customer Record", { align: "left" });
    doc.moveDown(0.5);
    doc
      .fontSize(10)
      .fillColor("#475569")
      .text(`Customer Code: ${customer.customerCode}`)
      .text(`Generated: ${new Date().toISOString()}`);

    doc.moveDown(1);
    doc.fontSize(13).fillColor("#0f172a").text("Customer Information");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .text(`Full Name: ${customer.fullName}`)
      .text(`Email: ${customer.email}`)
      .text(`Phone: ${customer.phone}`)
      .text(`Company: ${customer.company || "N/A"}`);

    doc.moveDown(1);
    doc.fontSize(13).text("Confidential Details");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .text(`National ID / SSN: ${sensitive.nationalId}`)
      .text(`Date of Birth: ${sensitive.dateOfBirth}`)
      .text(`Address: ${sensitive.address}`)
      .text(`Bank Account: ${sensitive.bankAccount || "N/A"}`);

    doc.end();
  });
}

export function resolveEmployeePdfPassword(
  employee,
  policy = "employee_dob_phone"
) {
  if (policy === "phone5_name5") {
    return resolvePhoneNamePassword(
      employee?.Full_Name,
      employee?.Phone_Number
    );
  }

  const dob = (employee?.Date_of_Birth || "").replaceAll("-", "");
  const phoneDigits = (employee?.Phone_Number || "").replace(/\D/g, "").slice(-4);
  if (!dob || !phoneDigits) {
    throw new Error(
      "Employee Date_of_Birth and Phone_Number are required to derive the PDF password"
    );
  }
  return `${dob}-${phoneDigits}`;
}

function resolvePhoneNamePassword(name, phone) {
  const phoneDigits = (phone || "").replace(/\D/g, "").slice(-5);
  const nameCharacters = Array.from((name || "").replace(/\s/gu, ""));
  if (phoneDigits.length < 5 || nameCharacters.length < 5) {
    throw new Error(
      "A phone number with five digits and a name with five characters are required for this password policy"
    );
  }
  return `${phoneDigits}-${nameCharacters.slice(0, 5).join("").toUpperCase()}`;
}

export function generateEmployeePdfBuffer(
  employee,
  { includeFinancial = false } = {}
) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text("Secure Employee Record", { align: "left" });
    doc.moveDown(0.5);
    doc
      .fontSize(10)
      .fillColor("#475569")
      .text(`Employee ID: ${employee.Employee_ID}`)
      .text(`Generated: ${new Date().toISOString()}`);

    doc.moveDown(1);
    doc.fontSize(13).fillColor("#0f172a").text("Employment Information");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .text(`Full Name: ${employee.Full_Name}`)
      .text(`Work Email: ${employee.Work_Email}`)
      .text(`Phone: ${employee.Phone_Number || "N/A"}`)
      .text(`Department: ${employee.Department}`)
      .text(`Designation: ${employee.Designation}`)
      .text(`Date of Joining: ${employee.Date_of_Joining}`)
      .text(`Employment Type: ${employee.Employment_Type || "N/A"}`)
      .text(`Employment Status: ${employee.Employment_Status || "Active"}`);

    doc.moveDown(1);
    doc.fontSize(13).text("Personal & Contact Details");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .text(`Date of Birth: ${employee.Date_of_Birth || "N/A"}`)
      .text(`Gender: ${employee.Gender || "N/A"}`)
      .text(
        `Address: ${employee.Address || "N/A"} ${employee.City || ""} ${employee.State || ""} ${employee.Postal_Code || ""}`
      )
      .text(
        `Emergency Contact: ${employee.Emergency_Contact_Name || "N/A"} (${employee.Emergency_Contact_Phone || "N/A"})`
      );

    if (includeFinancial) {
      doc.moveDown(1);
      doc.fontSize(13).text("Financial Information (Confidential)");
      doc.moveDown(0.4);
      doc
        .fontSize(10)
        .text(`Salary (INR): ${employee.Salary_INR || "N/A"}`)
        .text(`Bank Account: ${employee.Bank_Account_Number || "N/A"}`)
        .text(`IFSC Code: ${employee.IFSC_Code || "N/A"}`)
        .text(`PAN Number: ${employee.PAN_Number || "N/A"}`);
    }

    doc.end();
  });
}

/**
 * Encrypts a PDF buffer using genuine PDF AES-256 Revision 6 via qpdf.
 * Never silently downgrades to an older encryption revision.
 */
export async function encryptPdfAes256Rev6(pdfBuffer, userPassword) {
  const ownerPassword = crypto.randomBytes(24).toString("base64url");
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sdp-pdf-"));
  const inputPath = path.join(tempDir, "input.pdf");
  const outputPath = path.join(tempDir, "encrypted.pdf");

  try {
    await fs.writeFile(inputPath, pdfBuffer);
    const qpdfBin =
      process.env.QPDF_PATH ||
      (process.platform === "win32"
        ? "C:\\Program Files\\qpdf\\bin\\qpdf.exe"
        : "qpdf");

    try {
      await execFileAsync(qpdfBin, [
        "--encrypt",
        userPassword,
        ownerPassword,
        "256",
        "--",
        inputPath,
        outputPath,
      ]);
    } catch (err) {
      if (err.code === "ENOENT") {
        throw new QpdfUnavailableError(
          "qpdf binary is not installed on the host. Genuine PDF AES-256 Revision 6 encryption requires qpdf; refusing to silently downgrade."
        );
      }
      throw err;
    }

    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}
