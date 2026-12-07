
import express from "express";

import protect from "../middleware/authMiddleware.js";
import upload from "../middleware/uploadMiddleware.js";
import bulkExcelUpload from "../middleware/bulkExcelUploadMiddleware.js";

import {
  createProduct,
  getProducts,
  getProductBySlug,
  getMyProducts,
  updateProduct,
  deleteProduct,
  getProductsByCategorySlug,
  bulkUploadProducts,
  getBulkUploadStatus,
  downloadBulkUploadTemplate,
} from "../controllers/productController.js";

const router = express.Router();

// Bulk Excel Upload (async job)
router.post(
  "/bulk-upload",
  protect,
  bulkExcelUpload.single("file"),
  bulkUploadProducts
);

// Bulk upload Excel template (static path before :jobId)
router.get(
  "/bulk-upload/template",
  protect,
  downloadBulkUploadTemplate
);

// Bulk upload job status
router.get(
  "/bulk-upload/:jobId",
  protect,
  getBulkUploadStatus
);

// My listings
router.get("/my-listings", protect, getMyProducts);

// All products
router.get("/", getProducts);

// Category products
router.get("/category/:slug", getProductsByCategorySlug);

// Create product
router.post("/", protect, upload.array("images", 3), createProduct);

// Update product
// Update product with new images
router.put(
  "/:id",
  protect,
  upload.array("newImages", 10),
  updateProduct
);
// router.put("/:id", protect, updateProduct);

// Delete product
router.delete("/:id", protect, deleteProduct);

// Single product
router.get("/:slug", getProductBySlug);

export default router;
