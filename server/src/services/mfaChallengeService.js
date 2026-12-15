import { MfaChallenge } from "../models/MfaChallenge.js";
import { hashToken } from "../utils/jwt.js";
import {
  createMfaChallenge,
  isMfaChallengeConfigured,
} from "../utils/mfaChallenge.js";

export async function issueMfaChallenge(user, purpose) {
  if (!isMfaChallengeConfigured()) {
    throw new Error("MFA_CHALLENGE_SECRET must contain at least 32 characters");
  }
  const challenge = createMfaChallenge(user, purpose);
  await MfaChallenge.create({
    userId: user._id,
    jtiHash: hashToken(challenge.jti),
    purpose,
    expiresAt: challenge.expiresAt,
  });
  return challenge.token;
}

export async function isMfaChallengeActive(challenge) {
  return Boolean(
    await MfaChallenge.exists({
      userId: challenge.sub,
      jtiHash: hashToken(challenge.jti),
      purpose: challenge.purpose,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    })
  );
}

export async function consumeMfaChallenge(challenge) {
  const consumed = await MfaChallenge.findOneAndUpdate(
    {
      userId: challenge.sub,
      jtiHash: hashToken(challenge.jti),
      purpose: challenge.purpose,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { consumedAt: new Date() } },
    { returnDocument: "after" }
  );
  return Boolean(consumed);
}
