import mongoose from "mongoose";

const documentSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
      index: true,
    },
    fileName: { type: String, required: true },
    encryptionStandard: {
      type: String,
      default: "PDF-AES-256-R6",
    },
    encryptionRevision: { type: Number, default: 6 },
    status: {
      type: String,
      enum: ["generated", "encrypted", "sent", "failed", "deleted"],
      default: "generated",
      index: true,
    },
    passwordPolicyUsed: { type: String, required: true },
    sizeBytes: { type: Number, default: 0 },
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Document = mongoose.model("Document", documentSchema);
