import mongoose from "mongoose";

const encryptionKeyMetadataSchema = new mongoose.Schema(
  {
    keyId: { type: String, required: true, unique: true, index: true },
    keyVersion: { type: Number, required: true },
    provider: {
      type: String,
      enum: ["local", "aws-kms"],
      required: true,
    },
    algorithm: { type: String, default: "aes-256-gcm" },
    status: {
      type: String,
      enum: ["active", "retired", "compromised"],
      default: "active",
      index: true,
    },
    rotatedFromKeyId: { type: String, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

export const EncryptionKeyMetadata = mongoose.model(
  "EncryptionKeyMetadata",
  encryptionKeyMetadataSchema
);
