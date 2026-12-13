/**
 * Create (or promote) a TRIMLY Super Admin account.
 *
 * Usage (run from the backend folder):
 *   npm run create-admin -- --email admin@trimly.com --password "ChangeMe@123"
 *   npm run create-admin -- --email admin@trimly.com --password "ChangeMe@123" --name "Super Admin" --phone 03001234567
 *
 * - If no user has this email, a new user with the ADMIN role is created.
 * - If the user already exists, the ADMIN role is added and the password is
 *   set to the one given here.
 * ADMIN cannot be obtained through the public /auth/register API.
 */
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});
import "../config/env.js";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { setServers } from "dns";
import User from "../model/userModel.js";
import { ROLES } from "../config/role.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const readArg = (name) => {
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1]) return process.argv[index + 1];
  return process.env[`ADMIN_${name.toUpperCase()}`];
};

const fail = (message) => {
  console.error(`❌ ${message}`);
  process.exit(1);
};

const run = async () => {
  const email = (readArg("email") || "").trim().toLowerCase();
  const password = readArg("password") || "";
  const name = (readArg("name") || "Super Admin").trim();
  const phone = (readArg("phone") || "00000000001").trim();

  if (!email) fail('Email is required: --email admin@trimly.com');
  if (password.length < 8) fail('Password must be at least 8 characters: --password "YourStrongPass1"');
  if (!/^[a-zA-Z\s'-]+$/.test(name)) fail("Name can only contain letters, spaces, hyphens and apostrophes");
  if (!process.env.MONGO_URI) fail("MONGO_URI is not set. Check the .env file in the project root.");

  await mongoose.connect(process.env.MONGO_URI);
  console.log("✅ MongoDB connected");

  const hashedPassword = await bcrypt.hash(password, 10);
  const existing = await User.findOne({ email });

  if (existing) {
    const roles = new Set(existing.roles || []);
    roles.add(ROLES.ADMIN);
    existing.roles = [...roles];
    existing.password = hashedPassword;
    existing.deletedAt = null;
    await existing.save();
    console.log(`🎉 Existing user ${email} now has the ADMIN role. Password updated.`);
  } else {
    const phoneTaken = await User.findOne({ phone });
    if (phoneTaken) {
      fail(`Phone ${phone} is already used by another account. Pass a different one with --phone`);
    }

    await User.create({
      name,
      email,
      phone,
      password: hashedPassword,
      roles: [ROLES.ADMIN],
      isVerified: true,
    });
    console.log(`🎉 Super Admin created: ${email}`);
  }
};

run()
  .catch((error) => {
    console.error("❌ Failed to create Super Admin:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.connection.close();
  });
