import app from "./app.js";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { connectRateLimitStore } from "./middleware/rateLimiter.js";

async function start() {
  try {
    await connectDB();
    console.log("Connected to MongoDB");
    await connectRateLimitStore();

    app.listen(env.port, () => {
      console.log(`Server running on http://localhost:${env.port}`);
    });
  } catch (err) {
    console.error(`Failed to start server (${err.name})`);
    process.exit(1);
  }
}

start();
