import mongoose from "mongoose";

const publicKeyVersionSchema = new mongoose.Schema(
  {
    keyId: { type: String, required: true },
    keyVersion: { type: Number, required: true },
    publicKeyPem: { type: String, required: true },
    keyFingerprint: { type: String, required: true },
    algorithm: {
      type: String,
      enum: ["DHKEM(P-256,HKDF-SHA256)"],
      required: true,
    },
    curve: { type: String, enum: ["P-256"], required: true },
    status: {
      type: String,
      enum: ["active", "superseded", "revoked"],
      required: true,
    },
    createdAt: { type: Date, required: true, default: Date.now },
    revokedAt: { type: Date, default: null },
  },
  { _id: false }
);

const employeeDeviceSchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    deviceId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ["active", "revoked"],
      default: "active",
      index: true,
    },
    keyVersions: {
      type: [publicKeyVersionSchema],
      required: true,
      validate: {
        validator: (versions) => versions.length > 0,
        message: "A device must have at least one public key",
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true }
);

employeeDeviceSchema.index({ employeeId: 1, status: 1 });
employeeDeviceSchema.index(
  { "keyVersions.keyFingerprint": 1 },
  { unique: true }
);

export const EmployeeDevice = mongoose.model(
  "EmployeeDevice",
  employeeDeviceSchema
);
