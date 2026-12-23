import express from "express";
import protect from "../middleware/authMiddleware.js";
import adminMiddleware, { requireAdminRole } from "../middleware/adminMiddleware.js";
import { ROLE_SUPERADMIN } from "../constants/roles.js";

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

/* Admin CRM endpoints (superadmin only) */
router.get("/admin/all", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAllEnquiriesForAdmin);
router.get("/admin/:id", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), getAdminEnquiryById);
router.patch("/admin/:id/status", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), updateEnquiryStatusByAdmin);
router.patch("/admin/:id/assign", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), assignEnquiry);
router.post("/admin/:id/notes", adminMiddleware, requireAdminRole(ROLE_SUPERADMIN), addAdminEnquiryNote);

/* Supplier CRM endpoints */
router.get("/my", protect, getMyEnquiries);
router.get("/my/:id", protect, getMyEnquiryById);
router.post("/my/:id/notes", protect, addSupplierEnquiryNote);
router.patch("/:id/status", protect, updateEnquiryStatus);

export default router;
