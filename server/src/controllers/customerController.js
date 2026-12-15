import crypto from "node:crypto";
import { Customer } from "../models/Customer.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import {
  decryptCustomerPayload,
  encryptCustomerPayload,
} from "../services/encryption/envelopeEncryptionService.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import {
  createCustomerSchema,
  updateCustomerSchema,
} from "../validators/customerValidator.js";

function generateCustomerCode() {
  return `CUST-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function createCustomer(req, res, next) {
  try {
    const parsed = createCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        status: "error",
        message: "Validation failed",
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    const { fullName, email, phone, company, sensitive } = parsed.data;

    const customer = await Customer.create({
      customerCode: generateCustomerCode(),
      fullName,
      email,
      phone,
      company,
      createdBy: req.user._id,
    });

    const aadContext = `customer:${customer._id.toString()}`;
    const encrypted = await encryptCustomerPayload(sensitive, aadContext);

    await EncryptedCustomerData.create({
      customerId: customer._id,
      ...encrypted,
      updatedBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "CUSTOMER_CREATE",
      resourceType: "Customer",
      resourceId: customer._id,
      metadata: { customerCode: customer.customerCode },
    });

    return res.status(201).json({
      status: "success",
      data: { customer },
    });
  } catch (err) {
    next(err);
  }
}

export async function listCustomers(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const search = (req.query.search || "").trim();
    const status = req.query.status || "active";

    const filter = {};
    if (status !== "all") {
      filter.status = status;
    }
    if (search) {
      filter.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { customerCode: { $regex: search, $options: "i" } },
        { company: { $regex: search, $options: "i" } },
      ];
    }

    const [customers, total] = await Promise.all([
      Customer.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Customer.countDocuments(filter),
    ]);

    return res.json({
      status: "success",
      data: {
        customers,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getCustomerById(req, res, next) {
  try {
    const customer = await Customer.findById(req.params.id).lean();
    if (!customer) {
      return res.status(404).json({
        status: "error",
        message: "Customer not found",
      });
    }

    const includeDecrypted = req.query.decrypt === "true";
    let sensitive = null;

    if (includeDecrypted) {
      if (!["admin", "operator"].includes(req.user.role)) {
        return res.status(403).json({
          status: "error",
          message: "Not authorized to decrypt sensitive customer data",
        });
      }

      const encryptedRecord = await EncryptedCustomerData.findOne({
        customerId: customer._id,
      }).lean();

      if (encryptedRecord) {
        sensitive = await decryptCustomerPayload(encryptedRecord);
        await recordAuditLog({
          req,
          actor: req.user,
          action: "CUSTOMER_DECRYPT",
          resourceType: "EncryptedCustomerData",
          resourceId: customer._id,
          metadata: { customerCode: customer.customerCode },
        });
      }
    }

    return res.json({
      status: "success",
      data: {
        customer,
        sensitive,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateCustomer(req, res, next) {
  try {
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        status: "error",
        message: "Validation failed",
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({
        status: "error",
        message: "Customer not found",
      });
    }

    const { fullName, email, phone, company, sensitive } = parsed.data;
    if (fullName !== undefined) customer.fullName = fullName;
    if (email !== undefined) customer.email = email;
    if (phone !== undefined) customer.phone = phone;
    if (company !== undefined) customer.company = company;
    customer.updatedBy = req.user._id;
    await customer.save();

    if (sensitive) {
      const aadContext = `customer:${customer._id.toString()}`;
      const encrypted = await encryptCustomerPayload(sensitive, aadContext);
      await EncryptedCustomerData.findOneAndUpdate(
        { customerId: customer._id },
        { ...encrypted, updatedBy: req.user._id },
        { upsert: true, new: true }
      );
    }

    await recordAuditLog({
      req,
      actor: req.user,
      action: "CUSTOMER_UPDATE",
      resourceType: "Customer",
      resourceId: customer._id,
      metadata: {
        customerCode: customer.customerCode,
        reEncrypted: Boolean(sensitive),
      },
    });

    return res.json({
      status: "success",
      data: { customer },
    });
  } catch (err) {
    next(err);
  }
}

export async function archiveCustomer(req, res, next) {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({
        status: "error",
        message: "Customer not found",
      });
    }

    customer.status = "archived";
    customer.archivedAt = new Date();
    customer.updatedBy = req.user._id;
    await customer.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "CUSTOMER_ARCHIVE",
      resourceType: "Customer",
      resourceId: customer._id,
      metadata: { customerCode: customer.customerCode },
    });

    return res.json({
      status: "success",
      message: "Customer archived",
      data: { customer },
    });
  } catch (err) {
    next(err);
  }
}
