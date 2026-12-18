
import mongoose from "mongoose";

const noteSchema = new mongoose.Schema(
  {
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    authorType: { type: String, enum: ["admin", "supplier"], required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    authorName: { type: String, trim: true, default: "", maxlength: 120 },
    authorRole: { type: String, trim: true, default: "", maxlength: 40 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const enquirySchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    buyerName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    buyerPhone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
    },

    quantity: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 3000,
    },

    status: {
      type: String,
      enum: ["new", "contacted", "closed"],
      default: "new",
      index: true,
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
      index: true,
    },

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    assignedAt: {
      type: Date,
      default: null,
    },

    notes: {
      type: [noteSchema],
      default: [],
    },

    lastActivityAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Supplier enquiry listing
enquirySchema.index({ supplier: 1, createdAt: -1 });

// Admin: Latest enquiries
enquirySchema.index({ createdAt: -1 });

// Admin: Status filter + latest enquiries
enquirySchema.index({ status: 1, createdAt: -1 });

// CRM: assignment/activity views
enquirySchema.index({ assignedTo: 1, lastActivityAt: -1 });
enquirySchema.index({ lastActivityAt: -1, createdAt: -1 });

export default mongoose.models.Enquiry ||
  mongoose.model("Enquiry", enquirySchema);
