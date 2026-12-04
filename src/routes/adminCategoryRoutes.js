import express from "express";

import adminMiddleware from "../middleware/adminMiddleware.js";

import {
  getAdminCategories,
  getAdminCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
  updateCategoryStatus,
  addCategoryFAQ,
  updateCategoryFAQ,
  deleteCategoryFAQ,
  updateCategoryFAQOrder,
} from "../controllers/categoryController.js";

const router = express.Router();

// All routes require superadmin authentication
router.use(adminMiddleware);

// ==========================================
// CATEGORY MANAGEMENT
// ==========================================

// GET all categories with tree and product count
router.get("/", getAdminCategories);

// CREATE category / subcategory
router.post("/", createCategory);

// FAQ ordering
router.patch("/:id/faqs/order", updateCategoryFAQOrder);

// CATEGORY STATUS
router.patch("/:id/status", updateCategoryStatus);

// FAQ CRUD
router.post("/:id/faqs", addCategoryFAQ);

router.put(
  "/:id/faqs/:faqId",
  updateCategoryFAQ
);

router.delete(
  "/:id/faqs/:faqId",
  deleteCategoryFAQ
);

// GET single category
router.get("/:id", getAdminCategoryById);

// UPDATE category
router.put("/:id", updateCategory);

// DELETE category
router.delete("/:id", deleteCategory);

export default router;