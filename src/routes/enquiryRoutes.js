import express from "express";
import protect from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";

import {
  createEnquiry,
  getMyEnquiries,
  getMyEnquiryById,
  addSupplierEnquiryNote,
  updateEnquiryStatus,
  getAllEnquiriesForAdmin,
  getAdminEnquiryById,
  updateEnquiryStatusByAdmin,
  assignEnquiry,
  addAdminEnquiryNote,
} from "../controllers/enquiryController.js";

const router = express.Router();

/* Public enquiry submission */
router.post("/", createEnquiry);

/* Admin CRM endpoints */
router.get("/admin/all", adminMiddleware, getAllEnquiriesForAdmin);
router.get("/admin/:id", adminMiddleware, getAdminEnquiryById);
router.patch("/admin/:id/status", adminMiddleware, updateEnquiryStatusByAdmin);
router.patch("/admin/:id/assign", adminMiddleware, assignEnquiry);
router.post("/admin/:id/notes", adminMiddleware, addAdminEnquiryNote);

/* Supplier CRM endpoints */
router.get("/my", protect, getMyEnquiries);
router.get("/my/:id", protect, getMyEnquiryById);
router.post("/my/:id/notes", protect, addSupplierEnquiryNote);
router.patch("/:id/status", protect, updateEnquiryStatus);

export default router;
