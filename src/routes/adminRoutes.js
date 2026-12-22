
import express from "express";

import {
  adminLogin,
  getAdminProfile,
  changeAdminPassword,
  listAdminUsers,
  createAdminUser,
  updateAdminUser,
} from "../controllers/adminController.js";
import {
  getAdminProductStats,
  getAdminProducts,
  updateAdminProductStatus,
} from "../controllers/adminProductController.js";
import {
  getAdminUsers,
  getAdminUserById,
  updateAdminUser as updateSupplierUser,
  updateAdminUserStatus,
} from "../controllers/adminUserController.js";
import {
  getAdminSettings,
  updateAdminSettings,
} from "../controllers/settingController.js";

import adminMiddleware, { requireAdminRole } from "../middleware/adminMiddleware.js";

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
router.get("/users", adminMiddleware, requireAdminRole("superadmin"), getAdminUsers);

router.get("/users/:id", adminMiddleware, requireAdminRole("superadmin"), getAdminUserById);

router.put("/users/:id", adminMiddleware, requireAdminRole("superadmin"), updateSupplierUser);

router.patch(
  "/users/:id/status",
  adminMiddleware,
  requireAdminRole("superadmin"),
  updateAdminUserStatus
);

// Admin product management
router.get("/products/stats", adminMiddleware, requireAdminRole("superadmin"), getAdminProductStats);
router.get("/products", adminMiddleware, requireAdminRole("superadmin"), getAdminProducts);
router.patch(
  "/products/:id/status",
  adminMiddleware,
  requireAdminRole("superadmin"),
  updateAdminProductStatus
);

// Site settings (WhatsApp / contact number)
router.get("/settings", adminMiddleware, requireAdminRole("superadmin"), getAdminSettings);
router.put("/settings", adminMiddleware, requireAdminRole("superadmin"), updateAdminSettings);

// Team / role management
router.get("/team", adminMiddleware, requireAdminRole("superadmin", "supplier"), listAdminUsers);
router.post("/team", adminMiddleware, requireAdminRole("superadmin"), createAdminUser);
router.patch("/team/:id", adminMiddleware, requireAdminRole("superadmin"), updateAdminUser);

export default router;
