
import express from "express";

import {
  adminLogin,
  getAdminProfile,
  changeAdminPassword,
} from "../controllers/adminController.js";
import {
  getAdminProductStats,
  getAdminProducts,
  updateAdminProductStatus,
} from "../controllers/adminProductController.js";
import {
  getAdminUsers,
  getAdminUserById,
  updateAdminUser,
  updateAdminUserStatus,
} from "../controllers/adminUserController.js";
import {
  getAdminSettings,
  updateAdminSettings,
} from "../controllers/settingController.js";

import adminMiddleware from "../middleware/adminMiddleware.js";

const router = express.Router();

// Public route
router.post("/login", adminLogin);

// Protected admin profile routes
router.get("/me", adminMiddleware, getAdminProfile);

router.put(
  "/change-password",
  adminMiddleware,
  changeAdminPassword
);

// User management routes
router.get("/users", adminMiddleware, getAdminUsers);

router.get("/users/:id", adminMiddleware, getAdminUserById);

router.put("/users/:id", adminMiddleware, updateAdminUser);

router.patch(
  "/users/:id/status",
  adminMiddleware,
  updateAdminUserStatus
);

// Admin product management
router.get("/products/stats", adminMiddleware, getAdminProductStats);
router.get("/products", adminMiddleware, getAdminProducts);
router.patch(
  "/products/:id/status",
  adminMiddleware,
  updateAdminProductStatus
);

// Site settings (WhatsApp / contact number)
router.get("/settings", adminMiddleware, getAdminSettings);
router.put("/settings", adminMiddleware, updateAdminSettings);

export default router;
