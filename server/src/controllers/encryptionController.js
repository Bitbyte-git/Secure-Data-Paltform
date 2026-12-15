import { env } from "../config/env.js";
import { EncryptedCustomerData } from "../models/EncryptedCustomerData.js";
import { EncryptionKeyMetadata } from "../models/EncryptionKeyMetadata.js";
import {
  decryptCustomerPayload,
  encryptCustomerPayload,
} from "../services/encryption/envelopeEncryptionService.js";
import { recordAuditLog } from "../utils/auditLogger.js";

export async function getEncryptionStatus(req, res, next) {
  try {
    const keys = await EncryptionKeyMetadata.find().sort({ createdAt: -1 }).lean();
    const encryptedCount = await EncryptedCustomerData.countDocuments();

    return res.json({
      status: "success",
      data: {
        algorithm: "AES-256-GCM",
        provider: env.kms.provider,
        activeKeyId: env.kms.provider === "aws-kms" ? env.kms.awsKmsKeyId : env.kms.localKekId,
        encryptedRecordsCount: encryptedCount,
        keys,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyEncryption(req, res, next) {
  try {
    const sample = { probe: "verification-check", ts: Date.now() };
    const encrypted = await encryptCustomerPayload(sample, "verify:self-test");
    const decrypted = await decryptCustomerPayload(encrypted);

    const passed = decrypted.probe === sample.probe;
    await recordAuditLog({
      req,
      actor: req.user,
      action: "ENCRYPTION_SELF_TEST",
      resourceType: "Encryption",
      status: passed ? "success" : "failure",
    });

    return res.json({
      status: "success",
      data: {
        passed,
        algorithm: encrypted.algorithm,
        keyId: encrypted.keyId,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function rotateKeys(req, res, next) {
  try {
    const newVersion = (await EncryptionKeyMetadata.countDocuments()) + 1;
    const newKeyId = `${env.kms.provider}-kek-v${newVersion}`;

    await EncryptionKeyMetadata.updateMany(
      { status: "active" },
      { $set: { status: "retired" } }
    );

    const keyMeta = await EncryptionKeyMetadata.create({
      keyId: newKeyId,
      keyVersion: newVersion,
      provider: env.kms.provider,
      status: "active",
      createdBy: req.user._id,
    });

    await recordAuditLog({
      req,
      actor: req.user,
      action: "KEY_ROTATE",
      resourceType: "EncryptionKeyMetadata",
      resourceId: keyMeta._id,
      metadata: { keyId: newKeyId, keyVersion: newVersion },
    });

    return res.json({
      status: "success",
      data: { keyMetadata: keyMeta },
    });
  } catch (err) {
    next(err);
  }
}
