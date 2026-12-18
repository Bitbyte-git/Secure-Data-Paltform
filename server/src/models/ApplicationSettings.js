import mongoose from "mongoose";

const applicationSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    pdfPasswordPolicy: {
      type: String,
      enum: [
        "undecided",
        "customer_dob_phone",
        "phone5_name5",
        "per_document_random",
        "admin_template",
      ],
      default: "undecided",
    },
    kmsProvider: {
      type: String,
      enum: ["local", "aws-kms"],
      default: "local",
    },
    whatsappEnabled: { type: Boolean, default: false },
    whatsappDeliveryMode: {
      type: String,
      enum: ["hpke_carrier", "password_pdf"],
      default: "hpke_carrier",
    },
    retentionDays: { type: Number, default: 365 },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

export const ApplicationSettings = mongoose.model(
  "ApplicationSettings",
  applicationSettingsSchema
);
