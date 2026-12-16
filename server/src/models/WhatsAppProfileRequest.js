import mongoose from "mongoose";

const whatsAppProfileRequestSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, unique: true },
    senderPhoneHash: { type: String, required: true },
    senderPhoneLast4: { type: String, required: true },
    status: {
      type: String,
      enum: ["received", "processing", "rejected", "sent", "failed"],
      default: "received",
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    deviceId: { type: String, default: null },
    deliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WhatsAppDelivery",
      default: null,
    },
    failureCode: { type: String, default: null },
  },
  { timestamps: true }
);

export const WhatsAppProfileRequest = mongoose.model(
  "WhatsAppProfileRequest",
  whatsAppProfileRequestSchema
);
