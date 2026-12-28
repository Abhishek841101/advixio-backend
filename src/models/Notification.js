import mongoose from "mongoose";

// In-app CRM notifications. A recipient is either an Admin (_id) or a
// marketplace supplier User (_id), distinguished by recipientSource.
const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    recipientSource: {
      type: String,
      enum: ["admin", "user"],
      required: true,
      index: true,
    },
    recipientRole: {
      type: String,
      enum: ["superadmin", "salesperson", "supplier"],
      required: true,
    },
    type: {
      type: String,
      enum: [
        "lead_created",
        "lead_bulk",
        "lead_assigned",
        "lead_status",
        "lead_note",
        "lead_updated",
      ],
      required: true,
    },
    lead: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Lead",
      default: null,
    },
    href: {
      type: String,
      default: "/admin/leads",
      trim: true,
      maxlength: 200,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    body: {
      type: String,
      default: "",
      trim: true,
      maxlength: 400,
    },
    actorName: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, recipientSource: 1, readAt: 1, createdAt: -1 });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
