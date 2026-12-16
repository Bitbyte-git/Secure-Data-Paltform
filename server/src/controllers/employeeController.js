import crypto from "node:crypto";
import { Employee } from "../models/Employee.js";
import { EmployeeDevice } from "../models/EmployeeDevice.js";
import { EmployeeImportBatch } from "../models/EmployeeImportBatch.js";
import { decryptEmployeePayload } from "../services/employees/employeeDecryptionService.js";
import { createEmployeeProfilePackageCarrier } from "../services/employees/employeeProfilePackageDeliveryService.js";
import {
  EXPECTED_HEADERS,
  parseAndValidateEmployeeExcel,
  validateEmployeeRecord,
} from "../services/employees/excelParserService.js";
import { encryptCustomerPayload } from "../services/encryption/envelopeEncryptionService.js";
import { normalizeWhatsAppPhone } from "../services/whatsapp/phoneNumber.js";
import { recordAuditLog } from "../utils/auditLogger.js";
import { computeLookupHash } from "../utils/lookupHash.js";

const CONCURRENCY_LIMIT = 5;
const PROFILE_DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

async function findProfilePackageRecipient(employee, requestedDeviceId = null) {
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
    return {
      error: {
        status: 409,
        message:
          "Exactly one active registered device is required to create a profile package",
      },
    };
  }

  const [{ device, key }] = activeKeys;
  if (requestedDeviceId && requestedDeviceId !== device.deviceId) {
    return {
      error: {
        status: 404,
        message: "Registered device not found",
      },
    };
  }

  return {
    recipient: {
      employeeId: employee._id,
      deviceId: device.deviceId,
      keyId: key.keyId,
      keyVersion: key.keyVersion,
      publicKeyPem: key.publicKeyPem,
    },
  };
}

async function sendEmployeeProfilePackage(req, res, employee, recipient, action) {
  const { carrier, documentId, fileName } =
    await createEmployeeProfilePackageCarrier(employee, recipient);

  await recordAuditLog({
    req,
    actor: req.user,
    action,
    resourceType: "Employee",
    resourceId: employee._id,
    metadata: {
      deviceId: recipient.deviceId,
      documentId,
    },
    required: true,
  });

  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  return res.status(200).send(carrier);
}

export async function downloadOwnEmployeeProfilePackage(req, res, next) {
  try {
    const { deviceId } = req.body || {};
    if (
      typeof deviceId !== "string" ||
      !PROFILE_DEVICE_ID_PATTERN.test(deviceId)
    ) {
      return res.status(400).json({
        status: "error",
        message: "A valid registered deviceId is required",
      });
    }

    const employee = await Employee.findOne({
      _id: req.user.employeeId,
      employmentStatus: "active",
    }).lean();
    if (!employee) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const result = await findProfilePackageRecipient(employee, deviceId);
    if (result.error) {
      return res.status(result.error.status).json({
        status: "error",
        message: result.error.message,
      });
    }

    return await sendEmployeeProfilePackage(
      req,
      res,
      employee,
      result.recipient,
      "EMPLOYEE_PROFILE_PACKAGE_DOWNLOADED"
    );
  } catch (err) {
    return next(err);
  }
}

export async function downloadEmployeeProfilePackage(req, res, next) {
  try {
    const employee = await Employee.findOne({
      _id: req.params.id,
      employmentStatus: "active",
    }).lean();
    if (!employee) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const result = await findProfilePackageRecipient(employee);
    if (result.error) {
      return res.status(result.error.status).json({
        status: "error",
        message: result.error.message,
      });
    }

    return await sendEmployeeProfilePackage(
      req,
      res,
      employee,
      result.recipient,
      "EMPLOYEE_PROFILE_PACKAGE_ADMIN_DOWNLOADED"
    );
  } catch (err) {
    return next(err);
  }
}

export async function createEmployee(req, res, next) {
  try {
    const body = req.body;
    const allowedFields = new Set(
      EXPECTED_HEADERS.filter((header) => header !== "Employment_Status")
    );
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length === 0 ||
      Object.keys(body).some((field) => !allowedFields.has(field))
    ) {
      return res.status(400).json({
        status: "error",
        message: "Invalid employee data",
      });
    }

    const data = {};
    for (const [field, value] of Object.entries(body)) {
      if (typeof value !== "string") {
        return res.status(400).json({
          status: "error",
          message: "Employee fields must be strings",
        });
      }
      data[field] = value.trim();
    }

    const errors = validateEmployeeRecord(data);
    const phone = data.Phone_Number
      ? normalizeWhatsAppPhone(data.Phone_Number)
      : null;
    if (data.Phone_Number && !phone) {
      errors.push("Phone_Number must be a valid international phone number");
    }
    if (errors.length > 0) {
      return res.status(400).json({
        status: "error",
        message: errors.join("; "),
      });
    }

    const employeeIdHash = computeLookupHash(data.Employee_ID);
    const workEmailHash = computeLookupHash(data.Work_Email);
    const existing = await Employee.findOne({
      $or: [{ employeeIdHash }, { workEmailHash }],
    })
      .select("_id")
      .lean();
    if (existing) {
      return res.status(409).json({
        status: "error",
        message: "Employee ID or work email already exists",
      });
    }

    data.Employment_Status = "Active";
    const aadContext = `employee:${employeeIdHash}`;
    const encryptedData = await encryptCustomerPayload(data, aadContext);
    const employee = await Employee.create({
      employeeIdHash,
      workEmailHash,
      phoneNumberHash: phone ? computeLookupHash(phone) : null,
      departmentHash: computeLookupHash(data.Department),
      employmentStatus: "active",
      encryptedData,
      createdBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_CREATE",
      resourceType: "Employee",
      resourceId: employee._id,
      metadata: { employmentStatus: employee.employmentStatus },
      required: true,
    });

    return res.status(201).json({
      status: "success",
      data: {
        employee: {
          _id: employee._id,
          Employee_ID: data.Employee_ID,
          employmentStatus: employee.employmentStatus,
          createdAt: employee.createdAt,
        },
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        status: "error",
        message: "Employee ID or work email already exists",
      });
    }
    next(err);
  }
}

export async function previewEmployeeImport(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: "No .xlsx file uploaded",
      });
    }

    const originalName = (req.file.originalname || "").toLowerCase();
    if (!originalName.endsWith(".xlsx")) {
      return res.status(400).json({
        status: "error",
        message: "Only .xlsx files are accepted",
      });
    }

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_IMPORT_UPLOAD_INITIATED",
      resourceType: "EmployeeImportBatch",
      metadata: { sizeBytes: req.file.size },
    });

    const result = await parseAndValidateEmployeeExcel(req.file.buffer);
    const batchId = crypto.randomUUID();

    const encryptedStagedPayload = await encryptCustomerPayload(
      result.validRecords,
      `employee-batch:${batchId}`
    );

    await EmployeeImportBatch.create({
      batchId,
      status: "staged",
      totalRows: result.totalRows,
      validRows: result.validRows,
      invalidRows: result.invalidRows,
      duplicateRows: result.duplicateRows,
      encryptedStagedPayload,
      createdBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_IMPORT_PREVIEW",
      resourceType: "EmployeeImportBatch",
      resourceId: batchId,
      metadata: {
        totalRows: result.totalRows,
        validRows: result.validRows,
        invalidRows: result.invalidRows,
      },
    });

    return res.json({
      status: "success",
      data: {
        batchId,
        totalRows: result.totalRows,
        validRows: result.validRows,
        invalidRows: result.invalidRows,
        duplicateRows: result.duplicateRows,
        readyToImport: result.readyToImport,
        errors: result.errors,
        preview: result.preview,
      },
    });
  } catch (err) {
    return res.status(400).json({
      status: "error",
      message: err.message || "Failed to parse Excel file",
    });
  } finally {
    if (req.file?.buffer) {
      req.file.buffer.fill(0);
    }
  }
}

export async function confirmEmployeeImport(req, res, next) {
  try {
    const { batchId } = req.body || {};
    if (!batchId) {
      return res.status(400).json({
        status: "error",
        message: "batchId is required",
      });
    }

    const batch = await EmployeeImportBatch.findOne({ batchId });
    if (!batch) {
      return res.status(404).json({
        status: "error",
        message: "Import batch not found or expired",
      });
    }

    if (batch.status === "completed") {
      return res.json({
        status: "success",
        data: {
          batchId,
          alreadyConfirmed: true,
          ...batch.summary,
        },
      });
    }

    if (batch.invalidRows > 0) {
      return res.status(400).json({
        status: "error",
        message: "Cannot confirm import while validation errors exist",
      });
    }

    batch.status = "processing";
    await batch.save();

    const stagedRows = await decryptEmployeePayload(
      req,
      batch.encryptedStagedPayload,
      batch.batchId,
      "EmployeeImportBatch"
    );
    let importedCount = 0;
    let skippedCount = 0;
    const failures = [];

    for (let i = 0; i < stagedRows.length; i += CONCURRENCY_LIMIT) {
      const chunk = stagedRows.slice(i, i + CONCURRENCY_LIMIT);
      await Promise.all(
        chunk.map(async (item) => {
          try {
            const empIdHash = computeLookupHash(item.data.Employee_ID);
            const emailHash = computeLookupHash(item.data.Work_Email);
            const deptHash = computeLookupHash(item.data.Department);
            const phone = normalizeWhatsAppPhone(item.data.Phone_Number);

            const exists = await Employee.findOne({
              $or: [{ employeeIdHash: empIdHash }, { workEmailHash: emailHash }],
            })
              .select("_id")
              .lean();

            if (exists) {
              skippedCount += 1;
              return;
            }

            const encryptedData = await encryptCustomerPayload(
              item.data,
              `employee:${empIdHash}`
            );

            await Employee.create({
              employeeIdHash: empIdHash,
              workEmailHash: emailHash,
              phoneNumberHash: phone ? computeLookupHash(phone) : null,
              departmentHash: deptHash,
              employmentStatus:
                item.data.Employment_Status?.toLowerCase() === "archived"
                  ? "archived"
                  : "active",
              encryptedData,
              createdBy: req.user._id,
            });

            importedCount += 1;
          } catch (err) {
            failures.push({
              row: item.row,
              reason: err.message || "Encryption or persistence error",
            });
          }
        })
      );
    }

    const summary = {
      totalProcessed: stagedRows.length,
      importedCount,
      failedCount: failures.length,
      skippedCount,
      failures,
    };

    batch.status = failures.length > 0 && importedCount === 0 ? "failed" : "completed";
    batch.summary = summary;
    batch.confirmedBy = req.user._id;
    await batch.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_IMPORT_CONFIRM",
      resourceType: "EmployeeImportBatch",
      resourceId: batchId,
      status: batch.status === "failed" ? "failure" : "success",
      metadata: {
        importedCount,
        failedCount: failures.length,
        skippedCount,
      },
    });

    return res.json({
      status: "success",
      data: {
        batchId,
        ...summary,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function listEmployees(req, res, next) {
  try {
    const { page, limit, status, search } = req.employeeListQuery;

    const filter = {};
    if (status !== "all") {
      filter.employmentStatus = status;
    }
    if (search) {
      const h = computeLookupHash(search);
      filter.$or = [
        { employeeIdHash: h },
        { workEmailHash: h },
        { departmentHash: h },
      ];
    }

    const [records, total, activeCount, archivedCount] = await Promise.all([
      Employee.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Employee.countDocuments(filter),
      Employee.countDocuments({ employmentStatus: "active" }),
      Employee.countDocuments({ employmentStatus: "archived" }),
    ]);

    const employees = await Promise.all(
      records.map(async (rec) => {
        const data = await decryptEmployeePayload(
          req,
          rec.encryptedData,
          rec._id
        );
        return {
          _id: rec._id,
          employmentStatus: rec.employmentStatus,
          createdAt: rec.createdAt,
          Employee_ID: data.Employee_ID,
        };
      })
    );

    return res.json({
      status: "success",
      data: {
        employees,
        stats: {
          totalEmployees: activeCount + archivedCount,
          activeEmployees: activeCount,
          archivedEmployees: archivedCount,
        },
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

export async function getEmployeeById(req, res, next) {
  try {
    const rec = await Employee.findById(req.params.id).lean();
    if (!rec) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const data = await decryptEmployeePayload(req, rec.encryptedData, rec._id);

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_VIEW",
      resourceType: "Employee",
      resourceId: rec._id,
    });

    return res.json({
      status: "success",
      data: {
        employee: {
          _id: rec._id,
          employmentStatus: rec.employmentStatus,
          createdAt: rec.createdAt,
          updatedAt: rec.updatedAt,
          archivedAt: rec.archivedAt,
          ...data,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateEmployee(req, res, next) {
  try {
    const rec = await Employee.findById(req.params.id);
    if (!rec) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    const existingData = await decryptEmployeePayload(
      req,
      rec.encryptedData,
      rec._id
    );
    const updatedData = { ...existingData, ...req.employeeUpdates };

    const encryptedData = await encryptCustomerPayload(
      updatedData,
      rec.encryptedData.aadContext
    );

    rec.encryptedData = encryptedData;
    if (updatedData.Department) {
      rec.departmentHash = computeLookupHash(updatedData.Department);
    }
    if (updatedData.Work_Email) {
      rec.workEmailHash = computeLookupHash(updatedData.Work_Email);
    }
    const phone = normalizeWhatsAppPhone(updatedData.Phone_Number);
    rec.phoneNumberHash = phone ? computeLookupHash(phone) : null;
    rec.updatedBy = req.user._id;
    await rec.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_UPDATE",
      resourceType: "Employee",
      resourceId: rec._id,
    });

    return res.json({
      status: "success",
      data: {
        employee: {
          _id: rec._id,
          employmentStatus: rec.employmentStatus,
          updatedAt: rec.updatedAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function archiveEmployee(req, res, next) {
  try {
    const rec = await Employee.findById(req.params.id);
    if (!rec) {
      return res.status(404).json({
        status: "error",
        message: "Employee not found",
      });
    }

    rec.employmentStatus = "archived";
    rec.archivedAt = new Date();
    rec.updatedBy = req.user._id;
    await rec.save();

    await recordAuditLog({
      req,
      actor: req.user,
      action: "EMPLOYEE_ARCHIVE",
      resourceType: "Employee",
      resourceId: rec._id,
    });

    return res.json({
      status: "success",
      message: "Employee archived",
    });
  } catch (err) {
    next(err);
  }
}
