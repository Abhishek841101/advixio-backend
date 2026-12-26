
import express from "express";

import {
  adminLogin,
  getAdminProfile,
  changeAdminPassword,
  listAdminUsers,
  listEmployeeOptions,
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
import {
  adminLoginLimiter,
  adminPasswordChangeLimiter,
} from "../middleware/rateLimitMiddleware.js";
import { ROLE_SUPERADMIN, ROLE_SUPPLIER } from "../constants/roles.js";

const router = express.Router();

// Public route (rate-limited)
router.post("/login", adminLoginLimiter, adminLogin);

// Protected admin profile routes
router.get("/me", adminMiddleware, getAdminProfile);

router.put(
  "/change-password",
  adminPasswordChangeLimiter,
  adminMiddleware,
  requireAdminRole(ROLE_SUPERADMIN),
  changeAdminPassword
);

// User management routes
router.get("/users", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminUsers);

router.get("/users/:id", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminUserById);

router.put("/users/:id", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), updateSupplierUser);

router.patch(
  "/users/:id/status",
  adminMiddleware,
  requireAdminRole(ROLE_SUPERADMIN),
  updateAdminUserStatus
);

// Admin product management
router.get("/products/stats", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminProductStats);
router.get("/products", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminProducts);
router.patch(
  "/products/:id/status",
  adminMiddleware,
  requireAdminRole(ROLE_SUPERADMIN),
  updateAdminProductStatus
);

// Site settings (WhatsApp / contact number)
router.get("/settings", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminSettings);
router.put("/settings", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), updateAdminSettings);

// Employee names for lead filtering (superadmin sees all, supplier sees own salespeople)
router.get(
  "/employees",
  adminMiddleware,
  requireAdminRole(ROLE_SUPERADMIN, ROLE_SUPPLIER),
  listEmployeeOptions
);

// Team / role management (superadmin only)
router.get("/team", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), listAdminUsers);
router.post("/team", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), createAdminUser);
router.patch("/team/:id", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), updateAdminUser);

export default router;
