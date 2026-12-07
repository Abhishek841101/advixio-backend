import Setting from "../models/Setting.js";
import { normalizePhone } from "../utils/phone.js";

const SETTINGS_KEY = "site";

const DEFAULT_WHATSAPP_NUMBER = "918530955850";
const DEFAULT_CALL_NUMBER = "918530955850";

const INVALID_PHONE_MESSAGE =
  "Enter a valid phone number with country code, for example +91 85309 55850";

const getDefaultSettings = () => ({
  whatsappNumber: DEFAULT_WHATSAPP_NUMBER,
  callNumber: DEFAULT_CALL_NUMBER,
});

// GET /api/settings/public
// Returns only the two public numbers, even if the stored document is missing.
export const getPublicSettings = async (req, res) => {
  try {
    const setting = await Setting.findOne({ key: SETTINGS_KEY }).lean();

    const data = {
      whatsappNumber:
        setting?.whatsappNumber || DEFAULT_WHATSAPP_NUMBER,
      callNumber: setting?.callNumber || DEFAULT_CALL_NUMBER,
    };

    res.set(
      "Cache-Control",
      "public, max-age=60, stale-while-revalidate=300"
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to load site settings.",
    });
  }
};

// GET /api/admin/settings
// Returns the stored document, or the defaults when it does not exist yet.
export const getAdminSettings = async (req, res) => {
  try {
    const setting = await Setting.findOne({ key: SETTINGS_KEY }).lean();

    return res.status(200).json({
      success: true,
      data: setting || getDefaultSettings(),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to load site settings.",
    });
  }
};

// PUT /api/admin/settings
// Accepts { whatsappNumber, callNumber } and upserts the single document.
export const updateAdminSettings = async (req, res) => {
  try {
    const whatsappNumber = normalizePhone(req.body?.whatsappNumber);
    const callNumber = normalizePhone(req.body?.callNumber);

    if (!whatsappNumber || !callNumber) {
      return res.status(400).json({
        success: false,
        message: INVALID_PHONE_MESSAGE,
      });
    }

    const setting = await Setting.findOneAndUpdate(
      { key: SETTINGS_KEY },
      {
        $set: {
          key: SETTINGS_KEY,
          whatsappNumber,
          callNumber,
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    ).lean();

    return res.status(200).json({
      success: true,
      data: setting,
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: INVALID_PHONE_MESSAGE,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to save site settings.",
    });
  }
};
