import mongoose from "mongoose";

const whatsAppDeliverySchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Document",
      required: true,
      index: true,
    },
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
    recipientPhone: { type: String, default: null },
    recipientPhoneHash: { type: String, default: null },
    recipientPhoneLast4: { type: String, default: null },
    messageId: { type: String, default: null, index: true },
    mediaId: { type: String, default: null },
    status: {
      type: String,
      enum: ["queued", "sent", "delivered", "read", "failed"],
      default: "queued",
      index: true,
    },
    retryCount: { type: Number, default: 0 },
    errorMessage: { type: String, default: null },
    sentBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    webhookEvents: [
      {
        status: String,
        timestamp: Date,
        raw: mongoose.Schema.Types.Mixed,
      },
    ],
  },
  { timestamps: true }
);

export const WhatsAppDelivery = mongoose.model(
  "WhatsAppDelivery",
  whatsAppDeliverySchema
);
