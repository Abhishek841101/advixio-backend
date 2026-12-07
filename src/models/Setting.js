import mongoose from "mongoose";

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    // Digits only, with country code (no "+" or spaces).
    whatsappNumber: {
      type: String,
      default: "918530955850",
      trim: true,
    },

    // Digits only, with country code (no "+" or spaces).
    callNumber: {
      type: String,
      default: "918530955850",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

const Setting =
  mongoose.models.Setting || mongoose.model("Setting", settingSchema);

export default Setting;
