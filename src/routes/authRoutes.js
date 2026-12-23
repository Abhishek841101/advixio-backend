
import express from "express";

import {
  register,
  login,
  getProfile,
  updateProfile,
  changePassword,
} from "../controllers/authController.js";

import protect from "../middleware/authMiddleware.js";
import upload from "../middleware/uploadMiddleware.js";
import {
  adminPasswordChangeLimiter,
  authLoginLimiter,
} from "../middleware/rateLimitMiddleware.js";

const router = express.Router();

// Public routes
router.post("/register", register);
router.post("/login", authLoginLimiter, login);

// Protected profile routes
router.get("/profile", protect, getProfile);

router.put(
  "/profile",
  protect,
  upload.single("profileImage"),
  updateProfile
);

router.put("/change-password", adminPasswordChangeLimiter, protect, changePassword);

export default router;
