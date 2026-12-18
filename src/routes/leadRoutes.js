import express from "express";
import adminMiddleware, { requireAdminRole } from "../middleware/adminMiddleware.js";
import bulkExcelUpload from "../middleware/bulkExcelUploadMiddleware.js";

import {
  createLead,
  getAllLeadsForAdmin,
  getLeadById,
  updateLeadStatus,
  assignLead,
  addLeadNote,
  bulkUploadLeads,
  downloadLeadTemplate,
} from "../controllers/leadController.js";

const router = express.Router();

router.use(adminMiddleware);

router.get("/template", requireAdminRole("superadmin"), downloadLeadTemplate);
router.post(
  "/bulk",
  requireAdminRole("superadmin"),
  bulkExcelUpload.single("file"),
  bulkUploadLeads
);

router.post("/", createLead);
router.get("/", getAllLeadsForAdmin);
router.get("/:id", getLeadById);
router.patch("/:id/status", updateLeadStatus);
router.patch("/:id/assign", assignLead);
router.post("/:id/notes", addLeadNote);

export default router;
