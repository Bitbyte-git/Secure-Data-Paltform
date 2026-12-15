import { ApplicationSettings } from "../models/ApplicationSettings.js";
import { User } from "../models/User.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { hashPassword } from "../utils/password.js";

export async function getSettings(req, res, next) {
  try {
    let settings = await ApplicationSettings.findOne({ key: "global" }).lean();
    if (!settings) {
      settings = await ApplicationSettings.create({ key: "global" });
    }
    return res.json({ status: "success", data: { settings } });
  } catch (err) {
    next(err);
  }
}

export async function updateSettings(req, res, next) {
  try {
    const { pdfPasswordPolicy, kmsProvider, whatsappEnabled, retentionDays } = req.body;
    const settings = await ApplicationSettings.findOneAndUpdate(
      { key: "global" },
      {
        ...(pdfPasswordPolicy !== undefined && { pdfPasswordPolicy }),
        ...(kmsProvider !== undefined && { kmsProvider }),
        ...(whatsappEnabled !== undefined && { whatsappEnabled }),
        ...(retentionDays !== undefined && { retentionDays }),
        updatedBy: req.user._id,
      },
      { upsert: true, new: true, runValidators: true }
    );

    await recordAuditLog({
      req,
      actor: req.user,
      action: "SETTINGS_UPDATE",
      resourceType: "ApplicationSettings",
      resourceId: settings._id,
      metadata: { pdfPasswordPolicy: settings.pdfPasswordPolicy },
    });

    return res.json({ status: "success", data: { settings } });
  } catch (err) {
    next(err);
  }
}

export async function listUsers(req, res, next) {
  try {
    const users = await User.find().sort({ createdAt: -1 }).lean();
    return res.json({ status: "success", data: { users } });
  } catch (err) {
    next(err);
  }
}

export async function createUser(req, res, next) {
  try {
    const body = req.body;
    const allowedFields = new Set(["name", "email", "password"]);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((field) => !allowedFields.has(field))
    ) {
      return res.status(400).json({
        status: "error",
        message: "Invalid user data",
      });
    }

    const { name, email, password } = body;
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !name.trim() ||
      !email.trim() ||
      password.length < 8
    ) {
      return res.status(400).json({
        status: "error",
        message: "Name, email, and password (min 8 chars) are required",
      });
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role: "operator",
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "USER_CREATE",
      resourceType: "User",
      resourceId: user._id,
      metadata: { role: user.role },
    });

    return res.status(201).json({
      status: "success",
      data: {
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}
