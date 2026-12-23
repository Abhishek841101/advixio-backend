import express from "express";
import adminMiddleware, { requireAdminRole } from "../middleware/adminMiddleware.js";
import bulkExcelUpload from "../middleware/bulkExcelUploadMiddleware.js";
import { ROLE_SUPERADMIN } from "../constants/roles.js";

import {
  createLead,
  getAllLeadsForAdmin,
  getLeadById,
  updateLead,
  deleteLead,
  updateLeadPlan,
  updateLeadStatus,
  assignLead,
  addLeadNote,
  bulkUploadLeads,
  downloadLeadTemplate,
} from "../controllers/leadController.js";

const router = express.Router();

router.use(adminMiddleware);

router.get("/template", requireAdminRole(ROLE_SUPERADMIN), downloadLeadTemplate);
router.post(
  "/bulk",
  requireAdminRole(ROLE_SUPERADMIN),
  (req, res, next) => {
    bulkExcelUpload.single("file")(req, res, (error) => {
      if (error) {
        return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? "Excel file must be smaller than 50MB."
              : error.message || "Excel upload failed.",
        });
      }
      next();
    });
  },
  bulkUploadLeads
);

router.post("/", createLead);
router.get("/", getAllLeadsForAdmin);
router.get("/:id", getLeadById);
router.patch("/:id", requireAdminRole(ROLE_SUPERADMIN), updateLead);
router.delete("/:id", requireAdminRole(ROLE_SUPERADMIN), deleteLead);
router.patch("/:id/plan", updateLeadPlan);
router.patch("/:id/status", updateLeadStatus);
router.patch("/:id/assign", assignLead);
router.post("/:id/notes", addLeadNote);

export default router;
