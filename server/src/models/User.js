import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["admin", "operator", "auditor", "employee"],
      default: "operator",
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
    },
    isActive: { type: Boolean, default: true, index: true },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    mfaEnabled: { type: Boolean, default: false, index: true },
    mfaSecretEncrypted: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false,
    },
    mfaVerifiedAt: { type: Date, default: null },
    recoveryCodesHashed: {
      type: [String],
      default: [],
      select: false,
    },
    mfaLastUsedAt: { type: Date, default: null },
    mfaEnrollmentPending: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false,
    },
    mfaEnrollmentExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
    mfaFailedAttempts: { type: Number, default: 0, select: false },
    mfaLockUntil: { type: Date, default: null, select: false },
  },
  { timestamps: true }
);

userSchema.index({ employeeId: 1 }, { unique: true, sparse: true });

export const User = mongoose.model("User", userSchema);
