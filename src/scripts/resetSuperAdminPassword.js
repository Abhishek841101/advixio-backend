import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import Admin from "../models/Admin.js";
import { ROLE_SUPERADMIN } from "../constants/roles.js";
import { askHidden, askText, requireInteractiveTerminal } from "./prompt.js";

dotenv.config();

const resetSuperAdminPassword = async () => {
  requireInteractiveTerminal();

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing from .env");
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected.");

  const email = (await askText("Superadmin email: ")).toLowerCase().trim();
  const password = await askHidden("New password (min 12 characters): ");
  const confirmPassword = await askHidden("Confirm new password: ");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  if (password.length < 12) {
    throw new Error("Password must be at least 12 characters.");
  }

  if (password !== confirmPassword) {
    throw new Error("Passwords do not match.");
  }

  const admin = await Admin.findOne({ email, role: ROLE_SUPERADMIN });
  if (!admin) {
    throw new Error("No superadmin found with that email.");
  }

  admin.password = await bcrypt.hash(password, 12);
  await admin.save();

  console.log("\nSuperadmin password updated successfully.");
};

resetSuperAdminPassword()
  .catch((error) => {
    console.error(`\nPassword reset failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
