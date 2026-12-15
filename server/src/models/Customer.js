import mongoose from "mongoose";

/**
 * Stores ONLY searchable non-sensitive customer metadata.
 * Sensitive fields (SSN/nationalId, taxId, address, bankAccount, dob, notes)
 * are stored exclusively as authenticated ciphertext in EncryptedCustomerData.
 */
const customerSchema = new mongoose.Schema(
  {
    customerCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    fullName: { type: String, required: true, trim: true, maxlength: 160 },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    company: { type: String, trim: true, default: "" },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      index: true,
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

customerSchema.index({ fullName: "text", email: "text", customerCode: "text" });

export const Customer = mongoose.model("Customer", customerSchema);
