import mongoose from "mongoose";

/**
 * Employee record with zero plaintext PII.
 * Lookup fields use keyed HMAC-SHA256 hashes.
 */
const employeeSchema = new mongoose.Schema(
  {
    employeeIdHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    workEmailHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    phoneNumberHash: {
      type: String,
      default: null,
      index: true,
    },
    departmentHash: {
      type: String,
      required: true,
      index: true,
    },
    employmentStatus: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      index: true,
    },
    encryptedData: {
      ciphertext: { type: String, required: true },
      nonce: { type: String, required: true },
      authTag: { type: String, required: true },
      algorithm: { type: String, required: true, default: "aes-256-gcm" },
      keyId: { type: String, required: true },
      keyVersion: { type: Number, required: true, default: 1 },
      wrappedDek: { type: String, required: true },
      aadContext: { type: String, required: true },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Employee = mongoose.model("Employee", employeeSchema);
