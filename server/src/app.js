import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { apiRateLimiter } from "./middleware/rateLimiter.js";
import authRoutes from "./routes/authRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import documentRoutes from "./routes/documentRoutes.js";
import deviceRoutes from "./routes/deviceRoutes.js";
import employeeRoutes from "./routes/employeeRoutes.js";
import encryptionRoutes from "./routes/encryptionRoutes.js";
import settingsRoutes from "./routes/settingsRoutes.js";
import whatsappRoutes from "./routes/whatsappRoutes.js";

const app = express();

app.set("trust proxy", env.trustProxyHops);
app.use(helmet());
app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
  }),
);
app.use("/api", apiRateLimiter);
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buffer) => {
      if (req.originalUrl.startsWith("/api/whatsapp/webhook")) {
        req.rawBody = Buffer.from(buffer);
      }
    },
  })
);
app.use(cookieParser());

app.get("/api/health", (req, res) => {
  res.json({
    status: "success",
    message: "Secure Data Platform API is running",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/encryption", encryptionRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/devices", deviceRoutes);
app.use("/api/whatsapp", whatsappRoutes);
app.use("/api", dashboardRoutes);
app.use("/api", settingsRoutes);

app.use(errorHandler);

export default app;
