import { ApplicationSettings } from "../models/ApplicationSettings.js";
import { env } from "../config/env.js";
import { Customer } from "../models/Customer.js";
import { Document } from "../models/Document.js";
import { Employee } from "../models/Employee.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import { WhatsAppDelivery } from "../models/WhatsAppDelivery.js";
import { decryptAuthorizedPayload } from "../services/encryption/authorizedDecryptionService.js";
import { decryptEmployeePayload } from "../services/employees/employeeDecryptionService.js";
import {
  encryptPdfAes256Rev6,
  generateCustomerPdfBuffer,
  generateEmployeePdfBuffer,
  resolveDocumentPassword,
  resolveEmployeePdfPassword,
} from "../services/pdf/pdfService.js";
import {
  sendDocumentMessage,
  uploadMediaBuffer,
  verifyWebhookSignature,
} from "../services/whatsapp/whatsappService.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { computeLookupHash } from "../utils/lookupHash.js";

export async function getWhatsAppStatus(req, res) {
  return res.json({
    status: "success",
    data: {
      configured: Boolean(
        env.whatsapp.phoneNumberId && env.whatsapp.accessToken
      ),
      mockMode: env.whatsapp.mockMode,
      apiVersion: env.whatsapp.apiVersion,
    },
  });
}

export async function sendWhatsAppDocument(req, res, next) {
  const documentId = req.body?.documentId;
  try {
    if (!documentId) {
      return res.status(400).json({
        status: "error",
        message: "documentId is required",
      });
    }

    const doc = await Document.findById(documentId);
    if (!doc) {
      return res.status(404).json({
        status: "error",
        message: "Document not found",
      });
    }

    const hasCustomer = Boolean(doc.customerId);
    const hasEmployee = Boolean(doc.employeeId);
    if (hasCustomer === hasEmployee) {
      return res.status(409).json({
        status: "error",
        message: "Document source is invalid",
      });
    }

    const requestedPhoneInput =
      typeof req.body?.recipientPhone === "string"
        ? req.body.recipientPhone
        : "";
    const requestedPhone = requestedPhoneInput
      ? normalizeWhatsAppPhone(requestedPhoneInput)
      : null;
    if (requestedPhoneInput && !requestedPhone) {
      return res.status(400).json({
        status: "error",
        message: "A valid international recipient phone number is required",
      });
    }

    let recipientPhone = requestedPhone;
    let customerId = null;
    let employeeId = null;
    let protectedPdf;
    const fileName = String(doc.fileName || "document.pdf")
      .replace(/[^\w.-]/gu, "_")
      .slice(0, 120);

    if (hasEmployee) {
      if (!recipientPhone) {
        return res.status(400).json({
          status: "error",
          message: "A recipient phone number is required for employee documents",
        });
      }

      const employee = await Employee.findById(doc.employeeId).lean();
      if (!employee) {
        return res.status(404).json({
          status: "error",
          message: "Employee not found",
        });
      }

      employeeId = employee._id;
      const employeeData = await decryptEmployeePayload(
        req,
        employee.encryptedData,
        employee._id
      );
      const employeePdf = await generateEmployeePdfBuffer(employeeData, {
        includeFinancial: true,
      });
      const settings = await ApplicationSettings.findOne({
        key: "global",
      })
        .lean();
      const policy = settings?.pdfPasswordPolicy || "employee_dob_phone";
      const password = resolveEmployeePdfPassword(employeeData, policy);
      protectedPdf = await encryptPdfAes256Rev6(
        employeePdf,
        password
      );
    } else {
      const customer = await Customer.findById(doc.customerId).lean();
      if (!customer) {
        return res.status(404).json({
          status: "error",
          message: "Customer not found",
        });
      }
      customerId = customer._id;
      recipientPhone ||= normalizeWhatsAppPhone(customer.phone);
      if (!recipientPhone) {
        return res.status(400).json({
          status: "error",
          message: "A valid international recipient phone number is required",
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
        action: "CUSTOMER_WHATSAPP_DECRYPTION",
        resourceType: "Customer",
        resourceId: customer._id,
        operation: "whatsapp_document_delivery",
      });
      const settings = await ApplicationSettings.findOne({
        key: "global",
      })
        .lean();
      const policy =
        settings?.pdfPasswordPolicy &&
        settings.pdfPasswordPolicy !== "undecided"
          ? settings.pdfPasswordPolicy
          : doc.passwordPolicyUsed || "undecided";
      const password = resolveDocumentPassword(
        policy,
        customer,
        sensitive,
        req.body?.password
      );
      const customerPdf = await generateCustomerPdfBuffer(customer, sensitive);
      protectedPdf = await encryptPdfAes256Rev6(customerPdf, password);
    }

    const { mediaId } = await uploadMediaBuffer(protectedPdf, fileName);
    const { messageId, status } = await sendDocumentMessage({
      recipientPhone,
      mediaId,
      fileName,
      caption: "Your encrypted document is attached. Use its password to open it.",
    });

    const delivery = await WhatsAppDelivery.create({
      documentId: doc._id,
      customerId,
      employeeId,
      recipientPhone: employeeId ? null : recipientPhone,
      recipientPhoneHash: employeeId
        ? computeLookupHash(recipientPhone)
        : null,
      recipientPhoneLast4: employeeId ? recipientPhone.slice(-4) : null,
      mediaId,
      messageId,
      status,
      sentBy: req.user._id,
    });

    doc.status = "sent";
    await doc.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "WHATSAPP_DOCUMENT_SENT",
      resourceType: "WhatsAppDelivery",
      resourceId: delivery._id,
      metadata: {
        documentId: doc._id.toString(),
        customerId: customerId?.toString() || null,
        employeeId: employeeId?.toString() || null,
        messageId,
      },
    });

    return res.status(201).json({
      status: "success",
      data: { delivery },
    });
  } catch (err) {
    await recordAuditLog({
      req,
      actor: req.user,
      action: "WHATSAPP_DOCUMENT_SEND",
      resourceType: "Document",
      resourceId: documentId,
      status: "failure",
      metadata: {
        operation: "whatsapp_document_delivery",
        reason: "delivery_failed",
      },
    });
    next(err);
  }
}

export async function listDeliveries(req, res, next) {
  try {
    const deliveries = await WhatsAppDelivery.find()
      .populate("customerId", "customerCode fullName phone")
      .populate("employeeId", "employmentStatus")
      .populate("documentId", "fileName status")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.json({
      status: "success",
      data: { deliveries },
    });
  } catch (err) {
    next(err);
  }
}

function normalizeWhatsAppPhone(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[\s()-]/gu, "");
  const digits = normalized.startsWith("+") ? normalized.slice(1) : normalized;
  return /^[1-9]\d{7,14}$/u.test(digits) ? digits : null;
}

export function verifyWebhook(req, res) {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === env.whatsapp.webhookVerifyToken) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
}

export async function handleWebhook(req, res, next) {
  try {
    if (env.whatsapp.appSecret) {
      const signature = req.get("x-hub-signature-256");
      const rawBody = JSON.stringify(req.body);
      if (!verifyWebhookSignature(rawBody, signature, env.whatsapp.appSecret)) {
        return res.status(401).json({
          status: "error",
          message: "Invalid webhook signature",
        });
      }
    }

    const entries = req.body?.entry || [];
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const statuses = change.value?.statuses || [];
        for (const st of statuses) {
          if (st.id && st.status) {
            await WhatsAppDelivery.updateOne(
              { messageId: st.id },
              {
                $set: { status: st.status },
                $push: {
                  webhookEvents: {
                    status: st.status,
                    timestamp: new Date(),
                    raw: st,
                  },
                },
              }
            );
          }
        }
      }
    }
    return res.sendStatus(200);
  } catch (err) {
    next(err);
  }
}
