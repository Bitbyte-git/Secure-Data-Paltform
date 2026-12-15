import mongoose from "mongoose";

const employeeImportBatchSchema = new mongoose.Schema(
  {
    batchId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ["staged", "processing", "completed", "failed"],
      default: "staged",
      index: true,
    },
    totalRows: { type: Number, required: true },
    validRows: { type: Number, required: true },
    invalidRows: { type: Number, required: true },
    duplicateRows: { type: Number, required: true },
    encryptedStagedPayload: {
      ciphertext: { type: String, required: true },
      nonce: { type: String, required: true },
      authTag: { type: String, required: true },
      algorithm: { type: String, required: true },
      keyId: { type: String, required: true },
      keyVersion: { type: Number, required: true },
      wrappedDek: { type: String, required: true },
      aadContext: { type: String, required: true },
    },
    summary: {
      importedCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      skippedCount: { type: Number, default: 0 },
      failures: { type: Array, default: [] },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 60 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

export const EmployeeImportBatch = mongoose.model(
  "EmployeeImportBatch",
  employeeImportBatchSchema
);
