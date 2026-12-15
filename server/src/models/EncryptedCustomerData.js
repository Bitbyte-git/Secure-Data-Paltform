import mongoose from "mongoose";

const encryptedCustomerDataSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      unique: true,
      index: true,
    },
    ciphertext: { type: String, required: true },
    nonce: { type: String, required: true },
    authTag: { type: String, required: true },
    algorithm: { type: String, required: true, default: "aes-256-gcm" },
    keyId: { type: String, required: true, index: true },
    keyVersion: { type: Number, required: true, default: 1 },
    wrappedDek: { type: String, required: true },
    aadContext: { type: String, required: true },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

export const EncryptedCustomerData = mongoose.model(
  "EncryptedCustomerData",
  encryptedCustomerDataSchema
);
