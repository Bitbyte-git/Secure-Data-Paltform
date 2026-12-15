import { connectDB, disconnectDB } from "../config/db.js";
import { User } from "../models/User.js";
import { hashPassword } from "./password.js";

async function seedAdmin() {
  await connectDB();
  const email = "admin@securedata.local";
  const existing = await User.findOne({ email });
  if (existing) {
    console.log(`Admin user already exists: ${email}`);
  } else {
    const passwordHash = await hashPassword("Admin@123456!");
    await User.create({
      name: "System Administrator",
      email,
      passwordHash,
      role: "admin",
      isActive: true,
    });
    console.log(`Created admin user: ${email}`);
  }
  await disconnectDB();
}

seedAdmin().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
