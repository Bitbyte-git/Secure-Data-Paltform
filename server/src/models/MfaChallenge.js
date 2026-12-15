import mongoose from "mongoose";

const mfaChallengeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    jtiHash: { type: String, required: true, unique: true },
    purpose: {
      type: String,
      enum: ["login", "enrollment"],
      required: true,
    },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const MfaChallenge = mongoose.model("MfaChallenge", mfaChallengeSchema);
