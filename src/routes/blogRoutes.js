
import express from "express";

import {
  createBlog,
  updateBlog,
  getPublishedBlogs,
  getBlogBySlug,
  getBlogById,
} from "../controllers/blogController.js";

import uploadBlogMedia from "../middleware/blogUploadMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";

const router = express.Router();

const handleBlogUpload = (req, res, next) => {
  console.log("[BLOG ROUTES] Upload request:", req.method, req.originalUrl);

  uploadBlogMedia(req, res, (error) => {
    if (error) {
      console.error("[BLOG ROUTES] Upload failed:", error.message);

      const status =
        error.code === "LIMIT_FILE_SIZE" ||
        error.code === "BLOG_FILE_TOO_LARGE"
          ? 413
          : 400;

      return res.status(status).json({
        success: false,
        message: error.message || "Blog media upload failed.",
      });
    }

    next();
  });
};

// ADMIN PROTECTED ROUTES
router.post("/", adminMiddleware, handleBlogUpload, createBlog);
router.put("/:id", adminMiddleware, handleBlogUpload, updateBlog);
router.get("/admin/:id", adminMiddleware, getBlogById);

// PUBLIC ROUTES
router.get("/", getPublishedBlogs);
router.get("/slug/:slug", getBlogBySlug);
router.get("/:id", getBlogById);

export default router;
