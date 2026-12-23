import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import Admin from "../models/Admin.js";
import { ROLE_SUPERADMIN } from "../constants/roles.js";
import { askHidden, askText, requireInteractiveTerminal } from "./prompt.js";

dotenv.config();

const createSuperAdmin = async () => {
  requireInteractiveTerminal();

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing from .env");
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected.");

  const existingSuperadmins = await Admin.countDocuments({
    role: ROLE_SUPERADMIN,
  });

  if (existingSuperadmins > 0) {
    console.log(
      "A superadmin already exists. Only one superadmin is allowed. Use npm run reset-super-admin-password to recover access."
    );
    return;
  }

  console.log("\nCreate the single super-admin account (credentials are never stored in .env).\n");

  const name = await askText("Name: ");
  const email = (await askText("Email: ")).toLowerCase().trim();
  const password = await askHidden("Password (min 12 characters): ");
  const confirmPassword = await askHidden("Confirm password: ");

  if (name.length < 2) {
    throw new Error("Name must be at least 2 characters.");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  if (password.length < 12) {
    throw new Error("Password must be at least 12 characters.");
  }

  if (password !== confirmPassword) {
    throw new Error("Passwords do not match.");
  }

  const existingEmail = await Admin.findOne({ email }).lean();
  if (existingEmail) {
    throw new Error("An admin with this email already exists.");
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  await Admin.create({
    name,
    email,
    password: hashedPassword,
    role: ROLE_SUPERADMIN,
    isActive: true,
  });

  console.log("\nSuper admin created successfully on the server database.");
};

createSuperAdmin()
  .catch((error) => {
    console.error(`\nSuper admin setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
