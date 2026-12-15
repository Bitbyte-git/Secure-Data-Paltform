import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

const MFA_CHALLENGE_TTL = "10m";

function getChallengeSecret() {
  if (
    typeof env.mfaChallengeSecret !== "string" ||
    env.mfaChallengeSecret.length < 32
  ) {
    throw new Error("MFA_CHALLENGE_SECRET must contain at least 32 characters");
  }
  return env.mfaChallengeSecret;
}

export function isMfaChallengeConfigured() {
  return (
    typeof env.mfaChallengeSecret === "string" &&
    env.mfaChallengeSecret.length >= 32
  );
}

export function createMfaChallenge(user, purpose) {
  if (!["login", "enrollment"].includes(purpose)) {
    throw new Error("Unsupported MFA challenge purpose");
  }
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  return {
    token: jwt.sign(
      {
        sub: user._id.toString(),
        tokenUse: "mfa-pending",
        purpose,
        jti,
      },
      getChallengeSecret(),
      { expiresIn: MFA_CHALLENGE_TTL }
    ),
    jti,
    expiresAt,
  };
}

export function verifyMfaChallenge(token) {
  const decoded = jwt.verify(token, getChallengeSecret());
  if (
    typeof decoded !== "object" ||
    decoded.tokenUse !== "mfa-pending" ||
    !["login", "enrollment"].includes(decoded.purpose) ||
    typeof decoded.sub !== "string" ||
    typeof decoded.jti !== "string"
  ) {
    throw new Error("Invalid MFA challenge");
  }
  return decoded;
}
