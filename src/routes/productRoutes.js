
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
  uploadBulkImages,
  assignBulkImages,
} from "../controllers/productController.js";

const router = express.Router();

// Bulk Excel Upload (async job)
router.post(
  "/bulk-upload",
  protect,
  (req, res, next) => {
    bulkExcelUpload.single("file")(req, res, (error) => {
      if (error) {
        return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? "Excel file must be smaller than 50MB"
              : error.message || "Excel upload failed",
        });
      }

      next();
    });
  },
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

// Bulk product images: upload compressed files, then attach URLs
router.post(
  "/bulk-images/upload",
  protect,
  (req, res, next) => {
    upload.array("images", 10)(req, res, (error) => {
      if (error) {
        return res.status(400).json({
          success: false,
          message:
            error.message || "Image upload failed",
        });
      }

      next();
    });
  },
  uploadBulkImages
);

router.post(
  "/bulk-images/assign",
  protect,
  assignBulkImages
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
