import mongoose from "mongoose";

// ==========================================
// BULK UPLOAD JOB SCHEMA
// ==========================================
// Persists bulk product upload jobs so progress and results
// survive requests and server restarts. Processed by an
// in-process background worker (one job at a time).
// ==========================================

const bulkUploadJobSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    originalFilename: {
      type: String,
      trim: true,
      default: "",
    },

    status: {
      type: String,
      enum: ["queued", "processing", "completed", "failed"],
      default: "queued",
      index: true,
    },

    // Normalized Excel rows captured at request time so the
    // background worker does not depend on the uploaded file.
    rows: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },

    total: {
      type: Number,
      default: 0,
    },

    processed: {
      type: Number,
      default: 0,
    },

    created: {
      type: Number,
      default: 0,
    },

    skipped: {
      type: Number,
      default: 0,
    },

    failed: {
      type: Number,
      default: 0,
    },

    // Per-row outcome:
    // { row, name, status, message, productId, imageCount,
    //   skippedImages }
    results: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },

    errorReportBase64: {
      type: String,
      default: "",
    },

    errorReportFilename: {
      type: String,
      default: "",
    },

    errorMessage: {
      type: String,
      default: "",
    },

    startedAt: {
      type: Date,
    },

    completedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

const BulkUploadJob =
  mongoose.models.BulkUploadJob ||
  mongoose.model("BulkUploadJob", bulkUploadJobSchema);

export default BulkUploadJob;
