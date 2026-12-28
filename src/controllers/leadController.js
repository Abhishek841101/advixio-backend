import mongoose from "mongoose";
import zlib from "node:zlib";
import { promisify } from "node:util";
import XLSX from "xlsx";
import Lead from "../models/Lead.js";
import Admin from "../models/Admin.js";
import User from "../models/User.js";
import {
  ASSIGNABLE_ROLES,
  ROLE_SALESPERSON,
  ROLE_SUPPLIER,
  STAFF_ROLES,
  STATUS_EDITOR_ROLES,
  SUPERADMIN_ROLES,
} from "../constants/roles.js";
import { notifyBulkLeads, notifyLeadActivity } from "../utils/notify.js";

const gunzipBuffer = promisify(zlib.gunzip);

const STATUSES = [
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
];
const PRIORITIES = ["hot", "warm", "cold"];
const MAX_BULK_LEADS = 1000;

const isStaff = (role) => STAFF_ROLES.includes(role);
const canAssign = (role) => SUPERADMIN_ROLES.includes(role);
const canEditStatus = (role) => STATUS_EDITOR_ROLES.includes(role);

const leadFilter = (admin) => {
  if (!admin?._id) return { _id: null };

  if (admin.role === ROLE_SALESPERSON) {
    if (!admin.supplier) return { _id: null };
    return { assignedTo: admin._id, supplier: admin.supplier };
  }

  if (admin.role === ROLE_SUPPLIER) {
    if (!admin.supplier) return { _id: null };
    return { supplier: admin.supplier };
  }

  return {};
};

const sanitizeNote = (note = {}) => ({
  _id: note._id,
  message: note.message || "",
  authorType: note.authorType || "admin",
  authorId: note.authorId || null,
  authorName: note.authorName || "",
  authorRole: note.authorRole || "",
  createdAt: note.createdAt || null,
});

const shapeLead = (lead, admin) => {
  if (!lead) return lead;
  const shaped = {
    ...lead,
    notes: Array.isArray(lead.notes) ? lead.notes.map(sanitizeNote) : [],
  };

  // Follow-up/priority features are hidden from supplier accounts.
  if (admin?.role === ROLE_SUPPLIER) {
    delete shaped.priority;
    delete shaped.followUpAt;
  }

  return shaped;
};

const normalizePhoneKey = (value) => {
  const cleaned = String(value || "")
    .trim()
    .replace(/^p:/i, "");
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits;
};

const cleanBuyerPhone = (value) => {
  const key = normalizePhoneKey(value);
  return key || String(value || "").replace(/^p:/i, "").trim();
};

const cleanImportText = (value, maxLength) =>
  String(value || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const parseBudget = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return { amount: null };

  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { error: "Budget must be a numeric amount." };
  }

  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) {
    return { error: "Budget must be a numeric amount." };
  }

  return { amount };
};

const parseFlexibleBudget = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return { amount: null };

  const strict = parseBudget(raw);
  if (!strict.error) return strict;

  // Meta form answers are free text (e.g. "₹1–3_lakhs__", "Below 2 crore").
  // Use the lower bound with Indian unit shorthand when present; otherwise ignore.
  const text = raw
    .toLowerCase()
    .replace(/₹/g, "")
    .replace(/,/g, "")
    .replace(/[_]+/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/\bto\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const first = text.match(/(\d+(?:\.\d+)?)/);
  if (!first) return { amount: null };

  const amount = Number(first[1]);
  if (!Number.isFinite(amount) || amount < 0) return { amount: null };

  const unitMatch = text.match(
    /\d+(?:\.\d+)?\s*(crores?|crs?|lakhs?|lacs?|lac|lakh|k)\b/
  ) || text.match(/\b(crores?|crs?|lakhs?|lacs?|lac|lakh|k)\b/);
  const unit = unitMatch?.[1] || "";

  let multiplier = 1;
  if (/^cr/.test(unit)) multiplier = 10000000;
  else if (/^(la|l)/.test(unit)) multiplier = 100000;
  else if (unit === "k") multiplier = 1000;

  const result = amount * multiplier;
  if (!Number.isFinite(result) || result < 0 || result > 1e15) {
    return { amount: null };
  }

  return { amount: Math.round(result * 100) / 100 };
};

const normalizeHeader = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const readExcelBuffer = async (buffer) => {
  if (
    Buffer.isBuffer(buffer) &&
    buffer.length > 2 &&
    buffer[0] === 0x1f &&
    buffer[1] === 0x8b
  ) {
    return gunzipBuffer(buffer, { maxOutputLength: 50 * 1024 * 1024 });
  }
  return buffer;
};

const followUpDayBounds = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  return { start, next };
};

const parseFollowUpAt = (value) => {
  if (value === null || value === undefined || value === "") {
    return { date: null };
  }

  const raw = String(value).trim();
  if (!raw) return { date: null };

  // Date-only input (YYYY-MM-DD) is interpreted in server local time.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00`)
    : new Date(raw);

  if (!Number.isFinite(date.getTime())) {
    return { error: "Enter a valid follow-up date." };
  }

  return { date };
};

const populateLead = (query) =>
  query
    .populate("supplier", "name email companyName city state")
    .populate("assignedTo", "name email role")
    .populate("assignedBy", "name email role")
    .populate("createdBy", "name email role");

const resolveAssignee = async (assignedTo, supplierId = null) => {
  if (assignedTo === null || assignedTo === undefined || assignedTo === "") {
    return { id: null };
  }

  if (!mongoose.Types.ObjectId.isValid(String(assignedTo))) {
    return { error: "Invalid assignee ID." };
  }

  const admin = await Admin.findOne({
    _id: assignedTo,
    isActive: true,
    role: { $in: ASSIGNABLE_ROLES },
  }).select("_id name role supplier");

  if (!admin) {
    return { error: "Assignee not found or cannot receive leads." };
  }

  if (admin.role === ROLE_SALESPERSON) {
    if (!admin.supplier) {
      return { error: "This sales person is not linked to a supplier." };
    }
    if (!supplierId) {
      return { error: "Select a supplier before assigning a sales person." };
    }
    if (String(admin.supplier) !== String(supplierId)) {
      return { error: "This sales person does not belong to the lead's supplier." };
    }
  }

  return { id: admin._id };
};

/* =====================================================
   CREATE LEAD (admin manual entry)
   POST /api/leads
===================================================== */

export const createLead = async (req, res) => {
  try {
    const admin = req.admin;

    if (!canAssign(admin?.role)) {
      return res.status(403).json({ success: false, message: "Only superadmin can create leads." });
    }

    const {
      buyerName,
      buyerPhone,
      source,
      quantity,
      city,
      productName,
      budget,
      message,
      supplier,
      assignedTo,
    } = req.body || {};
    const name = String(buyerName || "").trim();
    const phone = String(buyerPhone || "").trim();
    const phoneKey = normalizePhoneKey(phone);
    const phoneDigits = phone.replace(/\D/g, "");

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ success: false, message: "Please enter a valid full name." });
    }

    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return res.status(400).json({ success: false, message: "Please enter a valid mobile number." });
    }

    const leadSource = String(source || "Manual").trim().slice(0, 60) || "Manual";
    const cleanQuantity = String(quantity || "").trim().slice(0, 100);
    const cleanCity = String(city || "").trim().slice(0, 100);
    const cleanProductName = String(productName || "").trim().slice(0, 150);
    const cleanMessage = String(message || "").trim().slice(0, 3000);
    const parsedBudget = parseBudget(budget);

    if (parsedBudget.error) {
      return res.status(400).json({ success: false, message: parsedBudget.error });
    }

    let supplierId = null;
    if (supplier !== undefined && supplier !== null && supplier !== "") {
      if (!mongoose.Types.ObjectId.isValid(String(supplier))) {
        return res.status(400).json({ success: false, message: "Invalid supplier." });
      }
      const supplierDoc = await User.findOne({
        _id: supplier,
        isActive: true,
      }).select("_id");
      if (!supplierDoc) {
        return res.status(404).json({ success: false, message: "Supplier not found." });
      }
      supplierId = supplierDoc._id;
    }

    let assigneeId = null;
    if (assignedTo !== undefined && assignedTo !== null && assignedTo !== "") {
      const assignee = await resolveAssignee(assignedTo, supplierId);
      if (assignee.error) {
        return res.status(400).json({ success: false, message: assignee.error });
      }
      assigneeId = assignee.id;
    }

    const lead = await Lead.create({
      buyerName: name,
      buyerPhone: phone,
      phoneKey,
      supplier: supplierId,
      source: leadSource,
      quantity: cleanQuantity,
      city: cleanCity,
      productName: cleanProductName,
      budget: parsedBudget.amount,
      message: cleanMessage,
      status: "new",
      assignedTo: assigneeId,
      assignedBy: assigneeId ? admin._id : null,
      assignedAt: assigneeId ? new Date() : null,
      createdBy: admin._id,
      lastActivityAt: new Date(),
    });

    const populated = await populateLead(Lead.findById(lead._id)).lean();

    await notifyLeadActivity({ event: "lead_created", lead: populated, actor: admin });

    return res.status(201).json({
      success: true,
      message: "Lead created successfully.",
      data: shapeLead(populated, admin),
    });
  } catch (error) {
    console.error("Create lead error:", error);
    return res.status(500).json({ success: false, message: "Unable to create lead." });
  }
};

/* =====================================================
   LIST LEADS (role-filtered)
   GET /api/leads
===================================================== */

export const getAllLeadsForAdmin = async (req, res) => {
  try {
    const admin = req.admin;

    if (!isStaff(admin?.role)) {
      return res.status(403).json({ success: false, message: "Admin access required." });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "all").trim().toLowerCase();
    const source = String(req.query.source || "all").trim();
    const assignedTo = String(req.query.assignedTo || "all").trim();
    const priority = String(req.query.priority || "all").trim().toLowerCase();
    const followUp = String(req.query.followUp || "all").trim().toLowerCase();

    const filter = { ...leadFilter(admin) };

    if (STATUSES.includes(status)) filter.status = status;
    if (source && source !== "all") filter.source = source;
    if (assignedTo === "unassigned") {
      filter.assignedTo = null;
    } else if (assignedTo && assignedTo !== "all") {
      if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
        return res.status(400).json({ success: false, message: "Invalid assignee filter." });
      }
      // Salesperson scope is already locked to self; only superadmin/supplier can filter.
      if (admin.role !== ROLE_SALESPERSON) {
        filter.assignedTo = assignedTo;
      }
    }

    // Priority/follow-up features are superadmin + salesperson only.
    if (admin.role !== ROLE_SUPPLIER) {
      if (PRIORITIES.includes(priority)) filter.priority = priority;

      const { start, next } = followUpDayBounds();
      if (followUp === "overdue") filter.followUpAt = { $lt: start };
      if (followUp === "today") filter.followUpAt = { $gte: start, $lt: next };
      if (followUp === "upcoming") filter.followUpAt = { $gte: next };
      if (followUp === "none") filter.followUpAt = null;
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { buyerName: regex },
        { buyerPhone: regex },
        { quantity: regex },
        { city: regex },
        { productName: regex },
        { source: regex },
        { message: regex },
      ];
    }

    const statsFilter = { ...leadFilter(admin) };

    const [
      leads,
      filteredTotal,
      total,
      newCount,
      cnrCount,
      callbackCount,
      detailsSharedCount,
      officeVisitCount,
      paymentDoneCount,
    ] = await Promise.all([
      populateLead(Lead.find(filter))
        .sort({ lastActivityAt: -1, createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      Lead.countDocuments(filter),
      Lead.countDocuments(statsFilter),
      Lead.countDocuments({ ...statsFilter, status: "new" }),
      Lead.countDocuments({ ...statsFilter, status: { $in: ["cnr_1", "cnr_2", "cnr_3"] } }),
      Lead.countDocuments({ ...statsFilter, followUpAt: { $ne: null } }),
      Lead.countDocuments({ ...statsFilter, status: "details_shared" }),
      Lead.countDocuments({ ...statsFilter, status: "office_visit" }),
      Lead.countDocuments({ ...statsFilter, status: "payment_done" }),
    ]);

    const totalPages = Math.ceil(filteredTotal / limit) || 1;

    return res.status(200).json({
      success: true,
      message: "Leads fetched successfully.",
      count: leads.length,
      data: leads.map((lead) => shapeLead(lead, admin)),
      stats: {
        total,
        new: newCount,
        cnr: cnrCount,
        callback: callbackCount,
        detailsShared: detailsSharedCount,
        officeVisit: officeVisitCount,
        paymentDone: paymentDoneCount,
      },
      pagination: {
        total: filteredTotal,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error("Get all leads error:", error);
    return res.status(500).json({ success: false, message: "Unable to load leads." });
  }
};

/* =====================================================
   LEAD DETAIL
   GET /api/leads/:id
===================================================== */

export const getLeadById = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;

    if (!isStaff(admin?.role)) {
      return res.status(403).json({ success: false, message: "Admin access required." });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    const lead = await populateLead(
      Lead.findOne({ _id: id, ...leadFilter(admin) })
    ).lean();

    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    return res.status(200).json({ success: true, data: shapeLead(lead, admin) });
  } catch (error) {
    console.error("Get lead detail error:", error);
    return res.status(500).json({ success: false, message: "Unable to load lead." });
  }
};

/* =====================================================
   UPDATE STATUS
   PATCH /api/leads/:id/status
===================================================== */

export const updateLeadStatus = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    const { status } = req.body || {};

    if (!canEditStatus(admin?.role)) {
      return res.status(403).json({
        success: false,
        message: "Supplier accounts are read-only. Only superadmin/salesperson can update status.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    if (!STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid lead status." });
    }

    const lead = await populateLead(
      Lead.findOneAndUpdate(
        { _id: id, ...leadFilter(admin) },
        { $set: { status, lastActivityAt: new Date() } },
        { new: true, runValidators: true }
      )
    ).lean();

    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    await notifyLeadActivity({ event: "lead_status", lead, actor: admin, status });

    return res.status(200).json({
      success: true,
      message: "Lead status updated.",
      data: shapeLead(lead, admin),
    });
  } catch (error) {
    console.error("Update lead status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update lead status." });
  }
};

/* =====================================================
   ASSIGN / UNASSIGN
   PATCH /api/leads/:id/assign
===================================================== */

export const assignLead = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    const { assignedTo } = req.body || {};

    if (!canAssign(admin?.role)) {
      return res.status(403).json({ success: false, message: "Only superadmin can assign leads." });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    const currentLead = await Lead.findById(id).select("supplier").lean();
    if (!currentLead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    const assignee = await resolveAssignee(assignedTo, currentLead.supplier);
    if (assignee.error) {
      return res.status(400).json({ success: false, message: assignee.error });
    }

    const lead = await populateLead(
      Lead.findByIdAndUpdate(
        id,
        {
          $set: {
            assignedTo: assignee.id,
            assignedBy: assignee.id ? admin._id : null,
            assignedAt: assignee.id ? new Date() : null,
            lastActivityAt: new Date(),
          },
        },
        { new: true }
      )
    ).lean();

    await notifyLeadActivity({ event: "lead_assigned", lead, actor: admin });

    return res.status(200).json({
      success: true,
      message: assignee.id ? "Lead assigned." : "Lead unassigned.",
      data: shapeLead(lead, admin),
    });
  } catch (error) {
    console.error("Assign lead error:", error);
    return res.status(500).json({ success: false, message: "Unable to assign lead." });
  }
};

/* =====================================================
   ADD NOTE
   POST /api/leads/:id/notes
===================================================== */

export const addLeadNote = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    const message = String(req.body?.message || "").trim();

    if (!canEditStatus(admin?.role)) {
      return res.status(403).json({
        success: false,
        message: "Supplier accounts are read-only. Only superadmin/salesperson can add notes.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    if (message.length < 2 || message.length > 2000) {
      return res.status(400).json({ success: false, message: "Note must be 2-2000 characters." });
    }

    const note = {
      message,
      authorType: "admin",
      authorId: admin._id,
      authorName: admin.name || admin.email || "Admin",
      authorRole: admin.role || "admin",
      createdAt: new Date(),
    };

    const lead = await populateLead(
      Lead.findOneAndUpdate(
        { _id: id, ...leadFilter(admin) },
        { $push: { notes: note }, $set: { lastActivityAt: new Date() } },
        { new: true }
      )
    ).lean();

    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    await notifyLeadActivity({ event: "lead_note", lead, actor: admin, note: message });

    return res.status(201).json({
      success: true,
      message: "Note added.",
      data: shapeLead(lead, admin),
    });
  } catch (error) {
    console.error("Add lead note error:", error);
    return res.status(500).json({ success: false, message: "Unable to add note." });
  }
};

/* =====================================================
   EDIT LEAD (superadmin only)
   PATCH /api/leads/:id
===================================================== */

export const updateLead = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;

    if (!canAssign(admin?.role)) {
      return res.status(403).json({ success: false, message: "Only superadmin can edit leads." });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    const currentLead = await Lead.findById(id).lean();
    if (!currentLead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    const body = req.body || {};
    const updates = {};

    if (Object.prototype.hasOwnProperty.call(body, "buyerName")) {
      const name = String(body.buyerName || "").trim();
      if (name.length < 2 || name.length > 100) {
        return res.status(400).json({ success: false, message: "Please enter a valid full name." });
      }
      updates.buyerName = name;
    }

    if (Object.prototype.hasOwnProperty.call(body, "buyerPhone")) {
      const phone = String(body.buyerPhone || "").trim();
      const phoneDigits = phone.replace(/\D/g, "");
      if (phoneDigits.length < 10 || phoneDigits.length > 15) {
        return res.status(400).json({ success: false, message: "Please enter a valid mobile number." });
      }
      updates.buyerPhone = phone;
      updates.phoneKey = normalizePhoneKey(phone);
    }

    if (Object.prototype.hasOwnProperty.call(body, "source")) {
      updates.source = String(body.source || "Manual").trim().slice(0, 60) || "Manual";
    }

    if (Object.prototype.hasOwnProperty.call(body, "quantity")) {
      updates.quantity = String(body.quantity || "").trim().slice(0, 100);
    }

    if (Object.prototype.hasOwnProperty.call(body, "city")) {
      updates.city = String(body.city || "").trim().slice(0, 100);
    }

    if (Object.prototype.hasOwnProperty.call(body, "productName")) {
      updates.productName = String(body.productName || "").trim().slice(0, 150);
    }

    if (Object.prototype.hasOwnProperty.call(body, "message")) {
      updates.message = String(body.message || "").trim().slice(0, 3000);
    }

    if (Object.prototype.hasOwnProperty.call(body, "budget")) {
      const parsedBudget = parseBudget(body.budget);
      if (parsedBudget.error) {
        return res.status(400).json({ success: false, message: parsedBudget.error });
      }
      updates.budget = parsedBudget.amount;
    }

    let effectiveSupplierId = currentLead.supplier
      ? String(currentLead.supplier)
      : null;

    if (Object.prototype.hasOwnProperty.call(body, "supplier")) {
      const supplier = body.supplier;
      if (supplier === null || supplier === undefined || supplier === "") {
        effectiveSupplierId = null;
        updates.supplier = null;
      } else {
        if (!mongoose.Types.ObjectId.isValid(String(supplier))) {
          return res.status(400).json({ success: false, message: "Invalid supplier." });
        }
        const supplierDoc = await User.findOne({ _id: supplier, isActive: true }).select("_id");
        if (!supplierDoc) {
          return res.status(404).json({ success: false, message: "Supplier not found." });
        }
        effectiveSupplierId = String(supplierDoc._id);
        updates.supplier = supplierDoc._id;
      }
    }

    const supplierChanged =
      effectiveSupplierId !== (currentLead.supplier ? String(currentLead.supplier) : null);

    if (Object.prototype.hasOwnProperty.call(body, "assignedTo")) {
      const assignee = await resolveAssignee(body.assignedTo, effectiveSupplierId);
      if (assignee.error) {
        return res.status(400).json({ success: false, message: assignee.error });
      }
      updates.assignedTo = assignee.id;
      updates.assignedBy = assignee.id ? admin._id : null;
      updates.assignedAt = assignee.id ? new Date() : null;
    } else if (supplierChanged && currentLead.assignedTo) {
      // Clear an assignment that no longer belongs to the lead's supplier.
      const assignee = await Admin.findOne({
        _id: currentLead.assignedTo,
        isActive: true,
        role: { $in: ASSIGNABLE_ROLES },
      }).select("_id supplier");

      if (!assignee || !effectiveSupplierId || String(assignee.supplier) !== effectiveSupplierId) {
        updates.assignedTo = null;
        updates.assignedBy = null;
        updates.assignedAt = null;
      }
    }

    updates.lastActivityAt = new Date();

    const lead = await populateLead(
      Lead.findByIdAndUpdate(id, { $set: updates }, { new: true, runValidators: true })
    ).lean();

    await notifyLeadActivity({ event: "lead_updated", lead, actor: admin });

    return res.status(200).json({
      success: true,
      message: "Lead updated successfully.",
      data: shapeLead(lead, admin),
    });
  } catch (error) {
    console.error("Update lead error:", error);
    return res.status(500).json({ success: false, message: "Unable to update lead." });
  }
};

/* =====================================================
   DELETE LEAD (superadmin only)
   DELETE /api/leads/:id
===================================================== */

export const deleteLead = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;

    if (!canAssign(admin?.role)) {
      return res.status(403).json({ success: false, message: "Only superadmin can delete leads." });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    const lead = await Lead.findByIdAndDelete(id).lean();
    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    return res.status(200).json({ success: true, message: "Lead deleted successfully." });
  } catch (error) {
    console.error("Delete lead error:", error);
    return res.status(500).json({ success: false, message: "Unable to delete lead." });
  }
};

/* =====================================================
   UPDATE PLAN (priority + follow-up; superadmin + salesperson)
   PATCH /api/leads/:id/plan
===================================================== */

export const updateLeadPlan = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    const body = req.body || {};

    if (!canEditStatus(admin?.role)) {
      return res.status(403).json({
        success: false,
        message: "Supplier accounts are read-only. Only superadmin/salesperson can update priority and follow-up.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead ID." });
    }

    const updates = {};

    if (Object.prototype.hasOwnProperty.call(body, "priority")) {
      const priority = body.priority;
      if (priority === null || priority === undefined || priority === "" || priority === "none") {
        updates.priority = null;
      } else if (PRIORITIES.includes(String(priority).trim().toLowerCase())) {
        updates.priority = String(priority).trim().toLowerCase();
      } else {
        return res.status(400).json({ success: false, message: "Invalid priority." });
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, "followUpAt")) {
      const parsed = parseFollowUpAt(body.followUpAt);
      if (parsed.error) {
        return res.status(400).json({ success: false, message: parsed.error });
      }
      updates.followUpAt = parsed.date;
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, message: "Nothing to update." });
    }

    updates.lastActivityAt = new Date();

    const lead = await populateLead(
      Lead.findOneAndUpdate(
        { _id: id, ...leadFilter(admin) },
        { $set: updates },
        { new: true, runValidators: true }
      )
    ).lean();

    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found." });
    }

    await notifyLeadActivity({ event: "lead_updated", lead, actor: admin });

    return res.status(200).json({
      success: true,
      message: "Follow-up and priority updated.",
      data: shapeLead(lead, admin),
    });
  } catch (error) {
    console.error("Update lead plan error:", error);
    return res.status(500).json({ success: false, message: "Unable to update follow-up and priority." });
  }
};

/* =====================================================
   BULK UPLOAD LEADS FROM EXCEL
   POST /api/leads/bulk
===================================================== */

export const bulkUploadLeads = async (req, res) => {
  try {
    const admin = req.admin;

    if (!canAssign(admin?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only superadmin can bulk upload leads.",
      });
    }

    const supplierValue = String(
      req.body?.supplier || req.query?.supplier || ""
    ).trim();

    if (!supplierValue || !mongoose.Types.ObjectId.isValid(supplierValue)) {
      return res.status(400).json({
        success: false,
        message: "Select a supplier before uploading leads.",
      });
    }

    const supplierDoc = await User.findOne({
      _id: supplierValue,
      isActive: true,
    })
      .select("_id name companyName")
      .lean();

    if (!supplierDoc) {
      return res.status(404).json({ success: false, message: "Supplier not found." });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ success: false, message: "Please upload an Excel file." });
    }

    let excelBuffer;
    try {
      excelBuffer = await readExcelBuffer(req.file.buffer);
    } catch {
      return res.status(400).json({
        success: false,
        message: "Could not read the uploaded file. Please export it again.",
      });
    }

    const workbook = XLSX.read(excelBuffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
      return res.status(400).json({ success: false, message: "Excel sheet is empty." });
    }

    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet, {
      defval: "",
      raw: false,
      blankrows: false,
    });

    if (!rows.length) {
      return res.status(400).json({ success: false, message: "No lead data found in Excel." });
    }

    if (rows.length > MAX_BULK_LEADS) {
      return res.status(400).json({
        success: false,
        message: `Maximum ${MAX_BULK_LEADS} leads can be uploaded at once.`,
      });
    }

    const salesPeople = await Admin.find({
      isActive: true,
      role: ROLE_SALESPERSON,
      supplier: supplierDoc._id,
    })
      .select("_id name email")
      .sort({ createdAt: 1 })
      .lean();

    if (!salesPeople.length) {
      return res.status(400).json({
        success: false,
        message: `Create at least one active sales person under ${supplierDoc.companyName || supplierDoc.name} before bulk uploading leads.`,
      });
    }

    const metaHeaders = new Set([
      "createdtime",
      "campaignname",
      "adid",
      "adsetname",
      "adname",
      "formid",
      "formname",
      "firstname",
      "lastname",
      "phonenumber",
      "whichequipmentareyouinterestedin",
      "whatisyourapproximateprojectbudget",
    ]);
    const isMetaExport = Object.keys(rows[0] || {}).some((key) =>
      metaHeaders.has(normalizeHeader(key))
    );

    const parsed = [];
    const errors = [];
    const seen = new Set();

    rows.forEach((row, index) => {
      const normalized = {};
      Object.entries(row).forEach(([key, value]) => {
        normalized[normalizeHeader(key)] = value;
      });

      const metaName = [normalized.firstname, normalized.lastname]
        .map((part) => String(part || "").trim())
        .filter(Boolean)
        .join(" ");

      const buyerName = cleanImportText(
        normalized.buyername ||
          normalized.buyer ||
          normalized.name ||
          normalized.fullname ||
          normalized.customername ||
          metaName ||
          "",
        100
      );

      const buyerPhone = cleanBuyerPhone(
        normalized.buyerphone ||
          normalized.buyermobile ||
          normalized.phone ||
          normalized.phonenumber ||
          normalized.mobilenumber ||
          normalized.mobile ||
          normalized.contactnumber ||
          normalized.contact ||
          normalized.whatsappnumber ||
          normalized.whatsapp ||
          ""
      );

      const city = cleanImportText(
        normalized.city ||
          normalized.cityname ||
          normalized.location ||
          normalized.town ||
          "",
        100
      );

      const productName = cleanImportText(
        normalized.productname ||
          normalized.product ||
          normalized.itemname ||
          normalized.item ||
          normalized.servicename ||
          normalized.whichequipmentareyouinterestedin ||
          "",
        150
      );

      const budgetValue = String(
        normalized.budget ||
          normalized.whatisyourapproximateprojectbudget ||
          ""
      ).trim();
      const parsedBudget = isMetaExport
        ? parseFlexibleBudget(budgetValue)
        : parseBudget(budgetValue);
      const phoneKey = normalizePhoneKey(buyerPhone);
      const excelRow = index + 2;

      if (
        buyerName.length < 2 ||
        buyerName.length > 100 ||
        phoneKey.length < 10 ||
        phoneKey.length > 15
      ) {
        errors.push({ row: excelRow, reason: "Name or mobile number is invalid." });
        return;
      }

      if (parsedBudget.error) {
        errors.push({ row: excelRow, reason: parsedBudget.error });
        return;
      }

      if (seen.has(phoneKey)) {
        errors.push({ row: excelRow, reason: "Duplicate mobile number in file." });
        return;
      }

      seen.add(phoneKey);

      parsed.push({
        buyerName,
        buyerPhone,
        phoneKey,
        source: "Excel",
        quantity: String(normalized.quantity || normalized.qty || "").trim().slice(0, 100),
        city,
        productName,
        budget: parsedBudget.amount,
        message: String(
          normalized.message ||
            normalized.requirementnotes ||
            normalized.requirement ||
            normalized.requirements ||
            normalized.notes ||
            normalized.remark ||
            normalized.remarks ||
            normalized.description ||
            ""
        )
          .trim()
          .slice(0, 3000),
      });
    });

    if (!parsed.length) {
      return res.status(400).json({
        success: false,
        message: "No valid leads found in Excel.",
        data: { errors: errors.slice(0, 50) },
      });
    }

    const existingLeads = await Lead.find({ supplier: supplierDoc._id })
      .select("buyerPhone phoneKey")
      .lean();
    const existingKeys = new Set();

    existingLeads.forEach((lead) => {
      const key = normalizePhoneKey(lead.phoneKey || lead.buyerPhone);
      if (key) existingKeys.add(key);
    });

    const toCreate = parsed.filter((item) => !existingKeys.has(item.phoneKey));
    const skippedExisting = parsed.length - toCreate.length;
    const now = new Date();

    const docs = toCreate.map((item, index) => ({
      ...item,
      status: "new",
      supplier: supplierDoc._id,
      assignedTo: salesPeople[index % salesPeople.length]._id,
      assignedBy: admin._id,
      assignedAt: now,
      createdBy: admin._id,
      notes: [],
      lastActivityAt: now,
    }));

    const created = docs.length ? await Lead.insertMany(docs, { ordered: false }) : [];

    const distribution = salesPeople.map((person) => ({
      _id: person._id,
      name: person.name,
      count: docs.filter(
        (doc) => String(doc.assignedTo) === String(person._id)
      ).length,
    }));

    await notifyBulkLeads({ distribution, supplierDoc, actor: admin });

    return res.status(200).json({
      success: true,
      message: `${created.length} lead${created.length === 1 ? "" : "s"} uploaded.`,
      data: {
        created: created.length,
        skippedExisting,
        invalid: errors.length,
        errors: errors.slice(0, 50),
        distribution,
        supplier: {
          _id: supplierDoc._id,
          name: supplierDoc.companyName || supplierDoc.name,
        },
      },
    });
  } catch (error) {
    console.error("Bulk upload leads error:", error);
    return res.status(500).json({ success: false, message: "Unable to bulk upload leads." });
  }
};

/* =====================================================
   EXCEL TEMPLATE
   GET /api/leads/template
===================================================== */

export const downloadLeadTemplate = async (req, res) => {
  try {
    const worksheet = XLSX.utils.aoa_to_sheet([
      [
        "Buyer Name",
        "Mobile Number",
        "City",
        "Product Name",
        "Quantity",
        "Budget",
        "Requirement / Notes",
      ],
      [
        "Rahul Sharma",
        "9876543210",
        "Nagpur",
        "Playground Equipment",
        "2 pieces",
        500000,
        "Interested in playground equipment.",
      ],
    ]);

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Leads");

    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="lead-bulk-template.xlsx"'
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Download lead template error:", error);
    return res.status(500).json({ success: false, message: "Unable to create template." });
  }
};
