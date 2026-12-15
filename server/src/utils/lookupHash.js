import crypto from "node:crypto";
import { env } from "../config/env.js";

export function computeLookupHash(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return crypto
    .createHmac("sha256", env.lookupHmacKey)
    .update(normalized)
    .digest("hex");
}
