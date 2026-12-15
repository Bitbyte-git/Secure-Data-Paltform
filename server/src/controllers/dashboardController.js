import { AuditLog } from "../models/AuditLog.js";
import { Customer } from "../models/Customer.js";
import { Document } from "../models/Document.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import { WhatsAppDelivery } from "../models/WhatsAppDelivery.js";

export async function getDashboardStats(req, res, next) {
  try {
    const [
      totalCustomers,
      encryptedRecords,
      documentsGenerated,
      deliveriesSent,
      recentActivities,
      securityEvents,
    ] = await Promise.all([
      Customer.countDocuments({ status: "active" }),
      EncryptedCustomerData.countDocuments(),
      Document.countDocuments(),
      WhatsAppDelivery.countDocuments({ status: { $in: ["sent", "delivered", "read"] } }),
      AuditLog.find().sort({ createdAt: -1 }).limit(10).lean(),
      AuditLog.find({
        action: { $in: ["AUTH_LOGIN_FAILED", "CUSTOMER_DECRYPT", "KEY_ROTATE"] },
      })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
    ]);

    return res.json({
      status: "success",
      data: {
        stats: {
          totalCustomers,
          encryptedRecords,
          documentsGenerated,
          deliveriesSent,
        },
        recentActivities,
        securityEvents,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function listAuditLogs(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const [logs, total] = await Promise.all([
      AuditLog.find()
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(),
    ]);

    return res.json({
      status: "success",
      data: {
        logs,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (err) {
    next(err);
  }
}
