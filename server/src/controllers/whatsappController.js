import crypto from "node:crypto";
import { ApplicationSettings } from "../models/ApplicationSettings.js";
import { env } from "../config/env.js";
import { Customer } from "../models/Customer.js";
import { Document } from "../models/Document.js";
import { Employee } from "../models/Employee.js";
import { EmployeeDevice } from "../models/EmployeeDevice.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import { WhatsAppDelivery } from "../models/WhatsAppDelivery.js";
import { WhatsAppProfileRequest } from "../models/WhatsAppProfileRequest.js";
import { decryptAuthorizedPayload } from "../services/encryption/authorizedDecryptionService.js";
import { createEmployeeProfilePdfCarrier } from "../services/employees/employeeProfileCarrierService.js";
import { createEmployeeProfilePackageV2 } from "../services/employees/employeeProfilePackageService.js";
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
  sendTextMessage,
  uploadMediaBuffer,
  verifyWebhookSignature,
} from "../services/whatsapp/whatsappService.js";
import { normalizeWhatsAppPhone } from "../services/whatsapp/phoneNumber.js";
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

export function verifyWebhook(req, res) {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    env.whatsapp.webhookVerifyToken &&
    mode === "subscribe" &&
    token === env.whatsapp.webhookVerifyToken
  ) {
    return res.status(200).send(challenge);
  }

  if (!env.whatsapp.webhookVerifyToken) {
    return res.status(503).json({
      status: "error",
      message: "WhatsApp webhook verification is not configured",
    });
  }
  return res.sendStatus(403);
}

export async function handleWebhook(req, res, next) {
  try {
    if (!env.whatsapp.appSecret) {
      return res.status(503).json({
        status: "error",
        message: "WhatsApp webhook signature verification is not configured",
      });
    }

    const signature = req.get("x-hub-signature-256");
    if (
      !Buffer.isBuffer(req.rawBody) ||
      !verifyWebhookSignature(
        req.rawBody,
        signature,
        env.whatsapp.appSecret
      )
    ) {
      return res.status(401).json({
        status: "error",
        message: "Invalid webhook signature",
      });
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

        for (const message of change.value?.messages || []) {
          if (
            message.type === "text" &&
            typeof message.text?.body === "string" &&
            message.text.body.trim().toUpperCase() === "PROFILE"
          ) {
            await processProfileRequest(message, req);
          }
        }
      }
    }
    return res.sendStatus(200);
  } catch (err) {
    next(err);
  }
}

async function processProfileRequest(message, req) {
  const senderPhone = normalizeWhatsAppPhone(message.from);
  if (!senderPhone || typeof message.id !== "string" || !message.id) {
    return;
  }

  let profileRequest;
  try {
    profileRequest = await WhatsAppProfileRequest.create({
      messageId: message.id,
      senderPhoneHash: computeLookupHash(senderPhone),
      senderPhoneLast4: senderPhone.slice(-4),
      status: "processing",
    });
  } catch (err) {
    if (err?.code === 11000) return;
    throw err;
  }

  let delivery = null;
  try {
    const employees = await Employee.find({
      phoneNumberHash: computeLookupHash(senderPhone),
      employmentStatus: "active",
    })
      .select("_id encryptedData employeeIdHash employmentStatus")
      .limit(2)
      .lean();

    if (employees.length !== 1) {
      await rejectProfileRequest(
        profileRequest,
        senderPhone,
        employees.length > 1
          ? "Multiple active employee records match this number. Contact your administrator."
          : "We could not verify an active employee account. Contact your administrator.",
        employees.length > 1 ? "ambiguous_employee" : "employee_not_found"
      );
      return;
    }

    const employee = employees[0];
    const devices = await EmployeeDevice.find({
      employeeId: employee._id,
      status: "active",
    }).lean();
    const activeKeys = devices.flatMap((device) =>
      device.keyVersions
        .filter((key) => key.status === "active")
        .map((key) => ({ device, key }))
    );

    if (activeKeys.length !== 1) {
      await rejectProfileRequest(
        profileRequest,
        senderPhone,
        activeKeys.length > 1
          ? "Multiple active devices are registered. Contact your administrator."
          : "No active device is registered. Contact your administrator.",
        activeKeys.length > 1 ? "ambiguous_device" : "device_not_found",
        employee._id
      );
      return;
    }

    const { device, key } = activeKeys[0];
    await profileRequest.updateOne({
      $set: { employeeId: employee._id, deviceId: device.deviceId },
    });
    const documentId = crypto.randomUUID();
    const securePackage = await createEmployeeProfilePackageV2({
      employee,
      recipient: {
        employeeId: employee._id,
        deviceId: device.deviceId,
        keyId: key.keyId,
        keyVersion: key.keyVersion,
        publicKeyPem: key.publicKeyPem,
      },
      documentId,
      fileName: "employee-profile.pdf",
    });
    const carrier = await createEmployeeProfilePdfCarrier(securePackage);
    const fileName = "employee-profile.pdf";
    const { mediaId } = await uploadMediaBuffer(carrier, fileName);

    delivery = await WhatsAppDelivery.create({
      profileRequestId: profileRequest._id,
      deliveryType: "employee_profile",
      employeeId: employee._id,
      recipientPhoneHash: profileRequest.senderPhoneHash,
      recipientPhoneLast4: profileRequest.senderPhoneLast4,
      mediaId,
      status: "queued",
    });

    const sent = await sendDocumentMessage({
      recipientPhone: senderPhone,
      mediaId,
      fileName,
      caption:
        "Your encrypted employee profile package is attached. Open it with the Secure Data Platform Viewer.",
    });
    delivery.messageId = sent.messageId;
    delivery.status = sent.status;
    await delivery.save();
    await profileRequest.updateOne({
      $set: {
        status: "sent",
        employeeId: employee._id,
        deviceId: device.deviceId,
        deliveryId: delivery._id,
      },
    });

    await recordAuditLog({
      req,
      action: "WHATSAPP_PROFILE_PACKAGE_SENT",
      resourceType: "WhatsAppProfileRequest",
      resourceId: profileRequest._id,
      metadata: {
        employeeId: employee._id.toString(),
        deviceId: device.deviceId,
        deliveryId: delivery._id.toString(),
      },
    });
  } catch (err) {
    if (delivery) {
      delivery.status = "failed";
      delivery.errorMessage = "Secure profile delivery failed";
      await delivery.save();
    }
    await profileRequest.updateOne({
      $set: { status: "failed", failureCode: "delivery_failed" },
    });
    console.error("WhatsApp PROFILE delivery failed", {
      errorName: err?.name || "Error",
      errorCode: err?.code || null,
    });
    await sendProfileReply(
      senderPhone,
      "We could not securely prepare your profile package. Try again later or contact your administrator."
    );
  }
}

async function rejectProfileRequest(
  profileRequest,
  senderPhone,
  message,
  failureCode,
  employeeId = null
) {
  await profileRequest.updateOne({
    $set: {
      status: "rejected",
      failureCode,
      ...(employeeId ? { employeeId } : {}),
    },
  });
  await sendProfileReply(senderPhone, message);
}

async function sendProfileReply(recipientPhone, text) {
  try {
    await sendTextMessage({ recipientPhone, text });
  } catch (err) {
    console.error("WhatsApp PROFILE reply failed", {
      errorName: err?.name || "Error",
      errorCode: err?.code || null,
    });
  }
}
