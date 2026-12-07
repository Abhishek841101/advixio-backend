import express from "express";

import { getPublicSettings } from "../controllers/settingController.js";

const router = express.Router();

// Public site settings (WhatsApp / contact number)
router.get("/public", getPublicSettings);

export default router;
