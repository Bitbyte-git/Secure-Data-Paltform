import crypto from "node:crypto";
import { Employee } from "../models/Employee.js";
import { EmployeeDevice } from "../models/EmployeeDevice.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { validateEmployeePublicKey } from "../services/devices/publicKeyValidationService.js";

const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

function isValidDeviceId(deviceId) {
  return typeof deviceId === "string" && DEVICE_ID_PATTERN.test(deviceId);
}

function activeKeyVersion(device) {
  return device.keyVersions.find((key) => key.status === "active");
}

function serializeDevice(device) {
  return {
    employeeId: device.employeeId,
    deviceId: device.deviceId,
    status: device.status,
    createdAt: device.createdAt,
    updatedAt: device.updatedAt,
    revokedAt: device.revokedAt,
    keyVersions: device.keyVersions.map((key) => ({
      keyId: key.keyId,
      keyVersion: key.keyVersion,
      publicKeyPem: key.publicKeyPem,
      algorithm: key.algorithm,
      curve: key.curve,
      status: key.status,
      createdAt: key.createdAt,
      revokedAt: key.revokedAt,
    })),
  };
}

function invalidKeyResponse(res, err) {
  return res.status(400).json({
    status: "error",
    message: err.message || "Invalid public key",
  });
}

export async function registerDevice(req, res, next) {
  const { deviceId, publicKeyPem } = req.body || {};
  if (!isValidDeviceId(deviceId)) {
    return res.status(400).json({
      status: "error",
      message: "deviceId must be 1-128 safe characters",
    });
  }

  let validatedKey;
  try {
    validatedKey = validateEmployeePublicKey(publicKeyPem);
  } catch (err) {
    return invalidKeyResponse(res, err);
  }

  try {
    const employee = await Employee.findOne({
      _id: req.user.employeeId,
      employmentStatus: "active",
    })
      .select("_id")
      .lean();
    if (!employee) {
      return res.status(403).json({
        status: "error",
        message: "Active employee account required",
      });
    }

    const existing = await EmployeeDevice.findOne({ deviceId })
      .select("_id")
      .lean();
    if (existing) {
      return res.status(409).json({
        status: "error",
        message: "Device is already registered",
      });
    }

    const key = {
      keyId: crypto.randomUUID(),
      keyVersion: 1,
      publicKeyPem: validatedKey.publicKeyPem,
      keyFingerprint: validatedKey.fingerprint,
      algorithm: validatedKey.algorithm,
      curve: validatedKey.curve,
      status: "active",
    };
    const device = await EmployeeDevice.create({
      employeeId: employee._id,
      deviceId,
      status: "active",
      keyVersions: [key],
      createdBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_DEVICE_REGISTERED",
      resourceType: "EmployeeDevice",
      resourceId: device.deviceId,
      metadata: {
        employeeId: employee._id.toString(),
        deviceId,
        keyId: key.keyId,
        keyVersion: key.keyVersion,
        curve: validatedKey.curve,
      },
    });

    return res.status(201).json({
      status: "success",
      data: { device: serializeDevice(device) },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        status: "error",
        message: err.keyPattern?.["keyVersions.keyFingerprint"]
          ? "Public key is already registered"
          : "Device is already registered",
      });
    }
    return next(err);
  }
}

export async function listDevices(req, res, next) {
  try {
    const devices = await EmployeeDevice.find()
      .sort({ createdAt: -1 })
      .lean();
    return res.json({
      status: "success",
      data: { devices: devices.map(serializeDevice) },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getDeviceById(req, res, next) {
  try {
    const device = await EmployeeDevice.findOne({
      deviceId: req.params.deviceId,
    }).lean();
    if (
      !device ||
      (req.user.role === "employee" &&
        device.employeeId.toString() !== req.user.employeeId?.toString())
    ) {
      return res.status(404).json({
        status: "error",
        message: "Device not found",
      });
    }

    return res.json({
      status: "success",
      data: { device: serializeDevice(device) },
    });
  } catch (err) {
    return next(err);
  }
}

export async function revokeDevice(req, res, next) {
  try {
    const device = await EmployeeDevice.findOne({
      deviceId: req.params.deviceId,
    });
    if (!device) {
      return res.status(404).json({
        status: "error",
        message: "Device not found",
      });
    }

    if (device.status === "revoked") {
      return res.json({
        status: "success",
        data: { device: serializeDevice(device), alreadyRevoked: true },
      });
    }

    const now = new Date();
    device.status = "revoked";
    device.revokedAt = now;
    device.revokedBy = req.user._id;
    device.keyVersions.forEach((key) => {
      key.status = "revoked";
      key.revokedAt = now;
    });
    await device.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_DEVICE_REVOKED",
      resourceType: "EmployeeDevice",
      resourceId: device.deviceId,
      metadata: {
        employeeId: device.employeeId.toString(),
        deviceId: device.deviceId,
      },
    });

    return res.json({
      status: "success",
      data: { device: serializeDevice(device), alreadyRevoked: false },
    });
  } catch (err) {
    return next(err);
  }
}

export async function rotateDeviceKey(req, res, next) {
  const { publicKeyPem } = req.body || {};
  let validatedKey;
  try {
    validatedKey = validateEmployeePublicKey(publicKeyPem);
  } catch (err) {
    return invalidKeyResponse(res, err);
  }

  try {
    const device = await EmployeeDevice.findOne({
      deviceId: req.params.deviceId,
      employeeId: req.user.employeeId,
    });
    if (!device) {
      return res.status(404).json({
        status: "error",
        message: "Device not found",
      });
    }
    if (device.status !== "active") {
      return res.status(409).json({
        status: "error",
        message: "A revoked device cannot rotate its key",
      });
    }

    const currentKey = activeKeyVersion(device);
    if (!currentKey) {
      return res.status(409).json({
        status: "error",
        message: "Device has no active public key",
      });
    }
    if (
      device.keyVersions.some(
        (key) => key.keyFingerprint === validatedKey.fingerprint
      )
    ) {
      return res.status(409).json({
        status: "error",
        message: "Public key is already associated with this device",
      });
    }

    currentKey.status = "superseded";
    const key = {
      keyId: crypto.randomUUID(),
      keyVersion:
        Math.max(...device.keyVersions.map((version) => version.keyVersion)) +
        1,
      publicKeyPem: validatedKey.publicKeyPem,
      keyFingerprint: validatedKey.fingerprint,
      algorithm: validatedKey.algorithm,
      curve: validatedKey.curve,
      status: "active",
    };
    device.keyVersions.push(key);
    await device.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_DEVICE_KEY_ROTATED",
      resourceType: "EmployeeDevice",
      resourceId: device.deviceId,
      metadata: {
        employeeId: device.employeeId.toString(),
        deviceId: device.deviceId,
        keyId: key.keyId,
        keyVersion: key.keyVersion,
      },
    });

    return res.status(201).json({
      status: "success",
      data: { device: serializeDevice(device) },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        status: "error",
        message: "Public key is already registered",
      });
    }
    return next(err);
  }
}

export async function listEmployeePublicKeys(req, res, next) {
  try {
    const employeeId =
      req.params.employeeId || req.user.employeeId?.toString();
    if (!employeeId) {
      return res.status(400).json({
        status: "error",
        message: "An employee account is required",
      });
    }

    if (
      req.user.role === "employee" &&
      employeeId !== req.user.employeeId?.toString()
    ) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const employee = await Employee.findOne({
      _id: employeeId,
      employmentStatus: "active",
    })
      .select("_id")
      .lean();
    if (!employee) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const devices = await EmployeeDevice.find({
      employeeId,
      status: "active",
    }).lean();
    const publicKeys = devices.flatMap((device) =>
      device.keyVersions
        .filter((key) => key.status === "active")
        .map((key) => ({
          employeeId: device.employeeId,
          deviceId: device.deviceId,
          deviceStatus: device.status,
          keyId: key.keyId,
          keyVersion: key.keyVersion,
          publicKeyPem: key.publicKeyPem,
          algorithm: key.algorithm,
          curve: key.curve,
          createdAt: key.createdAt,
        }))
    );

    return res.json({
      status: "success",
      data: { publicKeys },
    });
  } catch (err) {
    return next(err);
  }
}
