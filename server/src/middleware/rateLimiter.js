import crypto from "node:crypto";
import { createClient } from "redis";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { env } from "../config/env.js";
import { recordAuditLog } from "../utils/auditLogger.js";

const RATE_LIMIT_RESPONSE = {
  status: "error",
  message: "Too many requests. Please try again later.",
};

const redisClient = env.redisUrl ? createClient({ url: env.redisUrl }) : null;
let redisConnectionPromise = null;

if (redisClient) {
  redisClient.on("error", () => {
    console.error("Rate-limit Redis client error");
  });
}

export async function connectRateLimitStore() {
  if (!redisClient) return;
  if (redisConnectionPromise) {
    await redisConnectionPromise;
    return;
  }
  if (redisClient.isOpen) return;
  if (!redisConnectionPromise) {
    redisConnectionPromise = redisClient.connect().finally(() => {
      redisConnectionPromise = null;
    });
  }
  await redisConnectionPromise;
}

function createStore(prefix) {
  if (!redisClient) return undefined;
  return new RedisStore({
    prefix: `secure-data-platform:rate-limit:${prefix}:`,
    sendCommand: async (...args) => {
      await connectRateLimitStore();
      return redisClient.sendCommand(args);
    },
  });
}

function accountKey(req) {
  const identifier =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  if (!identifier) return `missing:${ipKeyGenerator(req.ip)}`;

  return `account:${crypto
    .createHmac("sha256", env.lookupHmacKey)
    .update(identifier)
    .digest("hex")}`;
}

function authenticatedUserKey(req) {
  return req.user?._id
    ? `user:${req.user._id.toString()}`
    : `ip:${ipKeyGenerator(req.ip)}`;
}

export function createRateLimiters({
  config = env.rateLimits,
  audit = recordAuditLog,
  storeFactory = createStore,
} = {}) {
  function makeLimiter({
    name,
    windowMs,
    max,
    keyGenerator,
    skipSuccessfulRequests = false,
  }) {
    const store = storeFactory(name);
    return rateLimit({
      windowMs,
      max,
      standardHeaders: true,
      legacyHeaders: false,
      ...(store ? { store } : {}),
      ...(keyGenerator ? { keyGenerator } : {}),
      ...(skipSuccessfulRequests ? { skipSuccessfulRequests: true } : {}),
      handler: async (req, res, _next, options) => {
        const resetTime = req.rateLimit?.resetTime;
        const retryAfter =
          resetTime instanceof Date
            ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
            : Math.max(1, Math.ceil(options.windowMs / 1000));
        res.setHeader("Retry-After", String(retryAfter));

        await audit({
          req,
          actor: req.user || null,
          action: "RATE_LIMIT_EXCEEDED",
          resourceType: "ApiRequest",
          status: "failure",
          metadata: {
            limiter: name,
            method: req.method,
            endpoint: req.path,
            reason: "rate_limit_exceeded",
          },
        });

        return res.status(429).json(RATE_LIMIT_RESPONSE);
      },
    });
  }

  return {
    apiRateLimiter: makeLimiter({
      name: "api-ip",
      windowMs: config.apiWindowMs,
      max: config.apiMax,
    }),
    authRateLimiter: makeLimiter({
      name: "auth-ip",
      windowMs: config.authWindowMs,
      max: config.authMax,
    }),
    loginIpRateLimiter: makeLimiter({
      name: "login-ip",
      windowMs: config.loginWindowMs,
      max: config.loginIpMax,
      skipSuccessfulRequests: true,
    }),
    loginAccountRateLimiter: makeLimiter({
      name: "login-account",
      windowMs: config.loginWindowMs,
      max: config.loginAccountMax,
      keyGenerator: accountKey,
      skipSuccessfulRequests: true,
    }),
    mfaVerificationIpRateLimiter: makeLimiter({
      name: "mfa-ip",
      windowMs: config.mfaWindowMs,
      max: config.mfaIpMax,
      skipSuccessfulRequests: true,
    }),
    mfaSetupIpRateLimiter: makeLimiter({
      name: "mfa-setup-ip",
      windowMs: config.mfaWindowMs,
      max: config.mfaIpMax,
    }),
    employeeReadIpRateLimiter: makeLimiter({
      name: "employee-read-ip",
      windowMs: config.employeeWindowMs,
      max: config.employeeReadMax,
    }),
    employeeReadUserRateLimiter: makeLimiter({
      name: "employee-read-user",
      windowMs: config.employeeWindowMs,
      max: config.employeeReadMax,
      keyGenerator: authenticatedUserKey,
    }),
    employeeWriteIpRateLimiter: makeLimiter({
      name: "employee-write-ip",
      windowMs: config.employeeWindowMs,
      max: config.employeeWriteMax,
    }),
    employeeWriteUserRateLimiter: makeLimiter({
      name: "employee-write-user",
      windowMs: config.employeeWindowMs,
      max: config.employeeWriteMax,
      keyGenerator: authenticatedUserKey,
    }),
    employeeImportIpRateLimiter: makeLimiter({
      name: "employee-import-ip",
      windowMs: config.employeeWindowMs,
      max: config.employeeImportMax,
    }),
    employeeImportUserRateLimiter: makeLimiter({
      name: "employee-import-user",
      windowMs: config.employeeWindowMs,
      max: config.employeeImportMax,
      keyGenerator: authenticatedUserKey,
    }),
    employeeDecryptionIpRateLimiter: makeLimiter({
      name: "employee-decryption-ip",
      windowMs: config.decryptWindowMs,
      max: config.decryptMax,
    }),
    employeeDecryptionUserRateLimiter: makeLimiter({
      name: "employee-decryption-user",
      windowMs: config.decryptWindowMs,
      max: config.decryptMax,
      keyGenerator: authenticatedUserKey,
    }),
    pdfIpRateLimiter: makeLimiter({
      name: "pdf-ip",
      windowMs: config.pdfWindowMs,
      max: config.pdfMax,
    }),
    pdfUserRateLimiter: makeLimiter({
      name: "pdf-user",
      windowMs: config.pdfWindowMs,
      max: config.pdfMax,
      keyGenerator: authenticatedUserKey,
    }),
    whatsappIpRateLimiter: makeLimiter({
      name: "whatsapp-ip",
      windowMs: config.whatsappWindowMs,
      max: config.whatsappMax,
    }),
    whatsappUserRateLimiter: makeLimiter({
      name: "whatsapp-user",
      windowMs: config.whatsappWindowMs,
      max: config.whatsappMax,
      keyGenerator: authenticatedUserKey,
    }),
  };
}

export const {
  apiRateLimiter,
  authRateLimiter,
  loginIpRateLimiter,
  loginAccountRateLimiter,
  mfaVerificationIpRateLimiter,
  mfaSetupIpRateLimiter,
  employeeReadIpRateLimiter,
  employeeReadUserRateLimiter,
  employeeWriteIpRateLimiter,
  employeeWriteUserRateLimiter,
  employeeImportIpRateLimiter,
  employeeImportUserRateLimiter,
  employeeDecryptionIpRateLimiter,
  employeeDecryptionUserRateLimiter,
  pdfIpRateLimiter,
  pdfUserRateLimiter,
  whatsappIpRateLimiter,
  whatsappUserRateLimiter,
} = createRateLimiters();
