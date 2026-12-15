import { ApplicationSettings } from "../models/ApplicationSettings.js";
import { Customer } from "../models/Customer.js";
import { Document } from "../models/Document.js";
import { Employee } from "../models/Employee.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import { decryptAuthorizedPayload } from "../services/encryption/authorizedDecryptionService.js";
import { decryptEmployeePayload } from "../services/employees/employeeDecryptionService.js";
import {
  encryptPdfAes256Rev6,
  generateCustomerPdfBuffer,
  generateEmployeePdfBuffer,
  resolveDocumentPassword,
  resolveEmployeePdfPassword,
} from "../services/pdf/pdfService.js";
import { recordAuditLog } from "../utils/auditLogger.js";

export async function generateDocument(req, res, next) {
  try {
    const customer = await Customer.findById(req.params.customerId).lean();
    if (!customer) {
      return res.status(404).json({
        status: "error",
        message: "Customer not found",
      });
    }

    const settings = await ApplicationSettings.findOne({ key: "global" }).lean();
    const policy = settings?.pdfPasswordPolicy || "undecided";

    if (policy === "undecided") {
      return res.status(400).json({
        status: "error",
        message:
          "PDF password policy is undecided. Configure it in Settings before generating PDFs.",
      });
    }

    const encryptedRecord = await EncryptedCustomerData.findOne({
      customerId: customer._id,
    }).lean();

    if (!encryptedRecord) {
      return res.status(404).json({
        status: "error",
        message: "Encrypted customer data not found",
      });
    }

    const sensitive = await decryptAuthorizedPayload({
      req,
      encryptedPayload: encryptedRecord,
      action: "CUSTOMER_PDF_DECRYPTION",
      resourceType: "Customer",
      resourceId: customer._id,
      operation: "customer_pdf_generation",
    });
    const password = resolveDocumentPassword(
      policy,
      customer,
      sensitive,
      req.body?.password
    );

    const rawPdf = await generateCustomerPdfBuffer(customer, sensitive);
    const encryptedPdf = await encryptPdfAes256Rev6(rawPdf, password);

    const fileName = `${customer.customerCode}-${Date.now()}.pdf`;
    const docRecord = await Document.create({
      customerId: customer._id,
      fileName,
      encryptionStandard: "PDF-AES-256-R6",
      encryptionRevision: 6,
      status: "encrypted",
      passwordPolicyUsed: policy,
      sizeBytes: encryptedPdf.length,
      generatedBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "DOCUMENT_GENERATE_ENCRYPTED",
      resourceType: "Document",
      resourceId: docRecord._id,
      metadata: {
        customerId: customer._id.toString(),
        fileName,
        encryptionRevision: 6,
      },
    });

    return res.status(201).json({
      status: "success",
      data: {
        document: docRecord,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function downloadCustomerPdf(req, res, next) {
  try {
    const customer = await Customer.findById(req.params.customerId).lean();
    if (!customer) {
      return res.status(404).json({
        status: "error",
        message: "Customer not found",
      });
    }

    const settings = await ApplicationSettings.findOne({ key: "global" }).lean();
    const policy = settings?.pdfPasswordPolicy || "undecided";

    if (policy === "undecided") {
      return res.status(400).json({
        status: "error",
        message:
          "PDF password policy is undecided. Configure it in Settings before generating PDFs.",
      });
    }

    const encryptedRecord = await EncryptedCustomerData.findOne({
      customerId: customer._id,
    }).lean();

    if (!encryptedRecord) {
      return res.status(404).json({
        status: "error",
        message: "Encrypted customer data not found",
      });
    }

    const sensitive = await decryptAuthorizedPayload({
      req,
      encryptedPayload: encryptedRecord,
      action: "CUSTOMER_PDF_DECRYPTION",
      resourceType: "Customer",
      resourceId: customer._id,
      operation: "customer_pdf_generation",
    });
    const password = resolveDocumentPassword(
      policy,
      customer,
      sensitive,
      req.body?.password
    );

    const rawPdf = await generateCustomerPdfBuffer(customer, sensitive);
    const encryptedPdf = await encryptPdfAes256Rev6(rawPdf, password);

    const fileName = `${customer.customerCode}-${Date.now()}.pdf`;
    const docRecord = await Document.create({
      customerId: customer._id,
      fileName,
      encryptionStandard: "PDF-AES-256-R6",
      encryptionRevision: 6,
      status: "encrypted",
      passwordPolicyUsed: policy,
      sizeBytes: encryptedPdf.length,
      generatedBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "DOCUMENT_DOWNLOAD_ENCRYPTED",
      resourceType: "Document",
      resourceId: docRecord._id,
      metadata: {
        customerId: customer._id.toString(),
        fileName,
        encryptionRevision: 6,
      },
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fileName}"`
    );
    return res.status(200).send(encryptedPdf);
  } catch (err) {
    next(err);
  }
}

export async function downloadEmployeePdf(req, res, next) {
  try {
    const empRecord = await Employee.findById(req.params.employeeId).lean();
    if (!empRecord) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const employeeData = await decryptEmployeePayload(
      req,
      empRecord.encryptedData,
      empRecord._id
    );
    const settings = await ApplicationSettings.findOne({ key: "global" }).lean();
    const policy = settings?.pdfPasswordPolicy || "employee_dob_phone";
    const password = resolveEmployeePdfPassword(employeeData, policy);
    const policyUsed =
      policy === "phone5_name5" ? policy : "employee_dob_phone";
    const includeFinancial = req.user.role === "admin";

    const rawPdf = await generateEmployeePdfBuffer(employeeData, {
      includeFinancial,
    });
    const encryptedPdf = await encryptPdfAes256Rev6(rawPdf, password);

    const fileName = `${employeeData.Employee_ID}-${Date.now()}.pdf`;
    const docRecord = await Document.create({
      employeeId: empRecord._id,
      fileName,
      encryptionStandard: "PDF-AES-256-R6",
      encryptionRevision: 6,
      status: "encrypted",
      passwordPolicyUsed: policyUsed,
      sizeBytes: encryptedPdf.length,
      generatedBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_PDF_DOWNLOAD_ENCRYPTED",
      resourceType: "Document",
      resourceId: docRecord._id,
      metadata: {
        employeeId: empRecord._id.toString(),
        fileName,
        encryptionRevision: 6,
      },
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fileName}"`
    );
    return res.status(200).send(encryptedPdf);
  } catch (err) {
    next(err);
  }
}

export async function listDocuments(req, res, next) {
  try {
    const documents = await Document.find()
      .populate("customerId", "customerCode fullName email phone")
      .populate("employeeId", "employmentStatus")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.json({
      status: "success",
      data: { documents },
    });
  } catch (err) {
    next(err);
  }
}

export async function getDocumentById(req, res, next) {
  try {
    const document = await Document.findById(req.params.id)
      .populate("customerId", "customerCode fullName email phone")
      .lean();

    if (!document) {
      return res.status(404).json({
        status: "error",
        message: "Document not found",
      });
    }

    return res.json({
      status: "success",
      data: { document },
    });
  } catch (err) {
    next(err);
  }
}
