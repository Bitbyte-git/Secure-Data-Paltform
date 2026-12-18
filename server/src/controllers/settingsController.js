import { ApplicationSettings } from "../models/ApplicationSettings.js";
import { Employee } from "../models/Employee.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { User } from "../models/User.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { computeLookupHash } from "../utils/lookupHash.js";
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
    const {
      pdfPasswordPolicy,
      kmsProvider,
      whatsappEnabled,
      whatsappDeliveryMode,
      retentionDays,
    } = req.body;
    const settings = await ApplicationSettings.findOneAndUpdate(
      { key: "global" },
      {
        ...(pdfPasswordPolicy !== undefined && { pdfPasswordPolicy }),
        ...(kmsProvider !== undefined && { kmsProvider }),
        ...(whatsappEnabled !== undefined && { whatsappEnabled }),
        ...(whatsappDeliveryMode !== undefined && { whatsappDeliveryMode }),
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
    const allowedFields = new Set([
      "name",
      "email",
      "password",
      "role",
      "employeeId",
    ]);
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

    const { name, email, password, role = "operator", employeeId } = body;
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !["operator", "employee"].includes(role) ||
      !name.trim() ||
      !email.trim() ||
      password.length < 8
    ) {
      return res.status(400).json({
        status: "error",
        message: "Name, email, and password (min 8 chars) are required",
      });
    }

    let linkedEmployee = null;
    if (role === "employee") {
      if (
        typeof employeeId !== "string" ||
        !/^[\da-f]{24}$/iu.test(employeeId)
      ) {
        return res.status(400).json({
          status: "error",
          message: "An employee record is required for employee accounts",
        });
      }

      linkedEmployee = await Employee.findOne({
        _id: employeeId,
        employmentStatus: "active",
        workEmailHash: computeLookupHash(email),
      })
        .select("_id")
        .lean();
      if (!linkedEmployee) {
        return res.status(400).json({
          status: "error",
          message: "Employee record and work email do not match",
        });
      }
    } else if (employeeId !== undefined) {
      return res.status(400).json({
        status: "error",
        message: "employeeId is only valid for employee accounts",
      });
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role,
      ...(linkedEmployee && { employeeId: linkedEmployee._id }),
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
          ...(user.employeeId && { employeeId: user.employeeId }),
          isActive: user.isActive,
        },
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        status: "error",
        message: "An account already exists for this email or employee",
      });
    }
    next(err);
  }
}

export async function convertUserToEmployee(req, res, next) {
  try {
    const { userId } = req.params;
    const body = req.body;
    if (
      !/^[\da-f]{24}$/iu.test(userId) ||
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((field) => field !== "employeeId") ||
      typeof body.employeeId !== "string" ||
      !/^[\da-f]{24}$/iu.test(body.employeeId)
    ) {
      return res.status(400).json({
        status: "error",
        message: "A valid user ID and employee ID are required",
      });
    }

    const user = await User.findById(userId)
      .select("name email role employeeId isActive")
      .lean();
    if (!user) {
      return res.status(404).json({
        status: "error",
        message: "User not found",
      });
    }
    if (user.role !== "operator" || !user.isActive) {
      return res.status(409).json({
        status: "error",
        message: "Only active operator accounts can be converted",
      });
    }

    const employee = await Employee.findOne({
      _id: body.employeeId,
      employmentStatus: "active",
      workEmailHash: computeLookupHash(user.email),
    })
      .select("_id")
      .lean();
    if (!employee) {
      return res.status(400).json({
        status: "error",
        message: "Employee record and user email do not match",
      });
    }

    const linkedUser = await User.findOne({
      employeeId: employee._id,
      _id: { $ne: user._id },
    })
      .select("_id")
      .lean();
    if (linkedUser) {
      return res.status(409).json({
        status: "error",
        message: "An account is already linked to this employee",
      });
    }

    const convertedUser = await User.findOneAndUpdate(
      { _id: user._id, role: "operator", isActive: true },
      { $set: { role: "employee", employeeId: employee._id } },
      { returnDocument: "after", runValidators: true }
    ).select("_id name email role employeeId isActive");
    if (!convertedUser) {
      return res.status(409).json({
        status: "error",
        message: "User account changed; refresh the user list and try again",
      });
    }

    await RefreshToken.updateMany(
      { userId: convertedUser._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    await recordAuditLog({
      req,
      actor: req.user,
      action: "USER_CONVERT_TO_EMPLOYEE",
      resourceType: "User",
      resourceId: convertedUser._id,
      metadata: {
        previousRole: "operator",
        role: "employee",
        employeeId: String(employee._id),
      },
      required: true,
    });

    return res.json({
      status: "success",
      data: {
        user: {
          _id: convertedUser._id,
          name: convertedUser.name,
          email: convertedUser.email,
          role: convertedUser.role,
          employeeId: convertedUser.employeeId,
          isActive: convertedUser.isActive,
        },
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        status: "error",
        message: "An account is already linked to this employee",
      });
    }
    next(err);
  }
}
