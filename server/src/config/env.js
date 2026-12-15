import dotenv from "dotenv";

dotenv.config();

function positiveInteger(name, fallback) {
  const rawValue = process.env[name];
  if (rawValue === undefined || rawValue.trim() === "") return fallback;
  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInteger(name, fallback) {
  const rawValue = process.env[name];
  if (rawValue === undefined || rawValue.trim() === "") return fallback;
  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

const trustProxyHops = nonNegativeInteger("TRUST_PROXY_HOPS", 0);
if (trustProxyHops > 5) {
  throw new Error("TRUST_PROXY_HOPS must not exceed 5");
}

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  trustProxyHops,
  redisUrl: process.env.REDIS_URL?.trim() || "",
  rateLimits: {
    authWindowMs: positiveInteger("AUTH_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    authMax: positiveInteger("AUTH_RATE_LIMIT_MAX", 60),
    loginWindowMs: positiveInteger("LOGIN_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    loginIpMax: positiveInteger("LOGIN_RATE_LIMIT_MAX", 10),
    loginAccountMax: positiveInteger("LOGIN_ACCOUNT_RATE_LIMIT_MAX", 5),
    mfaWindowMs: positiveInteger("MFA_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    mfaIpMax: positiveInteger("MFA_RATE_LIMIT_MAX", 5),
    apiWindowMs: positiveInteger("API_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    apiMax: positiveInteger("API_RATE_LIMIT_MAX", 300),
    employeeWindowMs: positiveInteger("EMPLOYEE_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    employeeReadMax: positiveInteger("EMPLOYEE_READ_RATE_LIMIT_MAX", 30),
    employeeWriteMax: positiveInteger("EMPLOYEE_WRITE_RATE_LIMIT_MAX", 20),
    employeeImportMax: positiveInteger("EMPLOYEE_IMPORT_RATE_LIMIT_MAX", 5),
    decryptWindowMs: positiveInteger("DECRYPT_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    decryptMax: positiveInteger("DECRYPT_RATE_LIMIT_MAX", 10),
    pdfWindowMs: positiveInteger("PDF_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    pdfMax: positiveInteger("PDF_RATE_LIMIT_MAX", 5),
    whatsappWindowMs: positiveInteger("WHATSAPP_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
    whatsappMax: positiveInteger("WHATSAPP_RATE_LIMIT_MAX", 10),
  },
  mongodbUri:
    process.env.MONGODB_URI || "mongodb://localhost:27017/secure_data_platform",
  jwt: {
    accessSecret:
      process.env.JWT_ACCESS_SECRET || "dev-only-access-secret-change-in-prod",
    refreshSecret:
      process.env.JWT_REFRESH_SECRET || "dev-only-refresh-secret-change-in-prod",
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  },
  mfaChallengeSecret: process.env.MFA_CHALLENGE_SECRET || "",
  kms: {
    provider: process.env.KMS_PROVIDER || "local",
    localKekHex:
      process.env.LOCAL_KEK_HEX ||
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    localKekId: process.env.LOCAL_KEK_ID || "local-dev-kek-v1",
    awsRegion: process.env.AWS_REGION || "us-east-1",
    awsKmsKeyId: process.env.AWS_KMS_KEY_ID || "",
  },
  lookupHmacKey:
    process.env.LOOKUP_HMAC_KEY || "dev-only-lookup-hmac-key-change-in-prod",
  employeeDataViewSecret: process.env.EMPLOYEE_DATA_VIEW_SECRET || "",
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || "v21.0",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "",
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || "",
    webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "",
    appSecret: process.env.WHATSAPP_APP_SECRET || "",
    mockMode: process.env.WHATSAPP_MOCK_MODE !== "false",
  },
};
