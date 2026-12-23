import mongoose from "mongoose";

const noteSchema = new mongoose.Schema(
  {
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    authorType: { type: String, enum: ["admin"], required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    authorName: { type: String, trim: true, default: "", maxlength: 120 },
    authorRole: { type: String, trim: true, default: "", maxlength: 40 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const leadSchema = new mongoose.Schema(
  {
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

    phoneKey: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    source: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
      default: "Manual",
      index: true,
    },

    quantity: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    city: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    productName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },

    budget: {
      type: Number,
      default: null,
      min: 0,
      index: true,
    },

    message: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
    },

    status: {
      type: String,
      enum: [
        "new",
        "cnr_1",
        "cnr_2",
        "cnr_3",
        "not_reachable",
        "switch_off",
        "details_shared",
        "office_visit",
        "interest",
        "payment_done",
      ],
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

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    priority: {
      type: String,
      enum: ["hot", "warm", "cold"],
      default: null,
      index: true,
    },

    followUpAt: {
      type: Date,
      default: null,
      index: true,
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

leadSchema.index({ source: 1, createdAt: -1 });
leadSchema.index({ assignedTo: 1, lastActivityAt: -1 });
leadSchema.index({ lastActivityAt: -1, createdAt: -1 });
leadSchema.index({ priority: 1, lastActivityAt: -1 });
leadSchema.index({ followUpAt: 1 });

export default mongoose.models.Lead || mongoose.model("Lead", leadSchema);
