import mongoose from "mongoose";
import Enquiry from "../models/Enquiry.js";
import Product from "../models/Product.js";
import Admin from "../models/Admin.js";
import {
  ASSIGNABLE_ROLES,
  ROLE_SALESPERSON,
  ROLE_SUPPLIER,
  STAFF_ROLES,
  STATUS_EDITOR_ROLES,
  SUPERADMIN_ROLES,
} from "../constants/roles.js";

const canManageAssignment = (role) => SUPERADMIN_ROLES.includes(role);
const isStaffAdmin = (role) => STAFF_ROLES.includes(role);
const canEditStatus = (role) => STATUS_EDITOR_ROLES.includes(role);

const adminEnquiryFilter = (admin) => {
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
  authorType: note.authorType || "",
  authorId: note.authorId || null,
  authorName: note.authorName || "",
  authorRole: note.authorRole || "",
  createdAt: note.createdAt || null,
});

const shapeEnquiry = (enquiry) => {
  if (!enquiry) return enquiry;
  return {
    ...enquiry,
    notes: Array.isArray(enquiry.notes) ? enquiry.notes.map(sanitizeNote) : [],
  };
};

/* =====================================================
   CREATE ENQUIRY
   POST /api/enquiries
   Public endpoint: buyer login is not required.
===================================================== */

export const createEnquiry = async (req, res) => {
  try {
    const {
      productSlug,
      buyerName,
      buyerPhone,
      quantity,
      message,
    } = req.body || {};

    if (
      typeof productSlug !== "string" ||
      !productSlug.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Product is required.",
      });
    }

    if (
      typeof buyerName !== "string" ||
      buyerName.trim().length < 2 ||
      buyerName.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid full name.",
      });
    }

    const phone = String(buyerPhone || "").trim();
    const phoneDigits = phone.replace(/\D/g, "");

    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid mobile number.",
      });
    }

    if (
      typeof message !== "string" ||
      message.trim().length < 5 ||
      message.trim().length > 3000
    ) {
      return res.status(400).json({
        success: false,
        message: "Please describe your requirement.",
      });
    }

    const cleanQuantity =
      typeof quantity === "string"
        ? quantity.trim().slice(0, 100)
        : "";

    const product = await Product.findOne({
      slug: productSlug.trim(),
    }).populate(
      "seller",
      "name email phone companyName city state isActive"
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    if (product.status && product.status !== "active") {
      return res.status(400).json({
        success: false,
        message: "This product is not currently accepting enquiries.",
      });
    }

    const supplierId =
      product.seller?._id || product.seller;

    if (
      !supplierId ||
      !mongoose.Types.ObjectId.isValid(String(supplierId))
    ) {
      return res.status(400).json({
        success: false,
        message: "Supplier is not available for this product.",
      });
    }

    if (
      product.seller &&
      typeof product.seller === "object" &&
      product.seller.isActive === false
    ) {
      return res.status(400).json({
        success: false,
        message: "This supplier is currently unavailable.",
      });
    }

    const enquiry = await Enquiry.create({
      product: product._id,
      supplier: supplierId,
      buyerName: buyerName.trim(),
      buyerPhone: phone,
      quantity: cleanQuantity,
      message: message.trim(),
      status: "new",
      lastActivityAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "Your enquiry has been submitted successfully.",
      data: {
        id: enquiry._id,
        status: enquiry.status,
        createdAt: enquiry.createdAt,
      },
    });
  } catch (error) {
    console.error("Create enquiry error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit your enquiry right now.",
    });
  }
};

/* =====================================================
   GET MY ENQUIRIES (Supplier)
===================================================== */

export const getMyEnquiries = async (req, res) => {
  try {
    const supplierId = req.user?._id || req.user?.id;

    if (!supplierId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const enquiries = await Enquiry.find({
      supplier: supplierId,
    })
      .populate("product", "name slug images price unit city state")
      .populate("assignedTo", "name email role")
      .sort({ lastActivityAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: enquiries.length,
      data: enquiries.map(shapeEnquiry),
    });
  } catch (error) {
    console.error("Get supplier enquiries error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load enquiries.",
    });
  }
};

export const getMyEnquiryById = async (req, res) => {
  try {
    const supplierId = req.user?._id || req.user?.id;
    const { id } = req.params;

    if (!supplierId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
    }

    const enquiry = await Enquiry.findOne({ _id: id, supplier: supplierId })
      .populate("product", "name slug images price unit city state")
      .populate("assignedTo", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(200).json({ success: true, data: shapeEnquiry(enquiry) });
  } catch (error) {
    console.error("Get supplier enquiry detail error:", error);
    return res.status(500).json({ success: false, message: "Unable to load enquiry." });
  }
};

/* =====================================================
   UPDATE ENQUIRY STATUS (Supplier - own enquiries)
===================================================== */

export const updateEnquiryStatus = async (req, res) => {
  try {
    const supplierId = req.user?._id || req.user?.id;
    const { id } = req.params;
    const { status } = req.body || {};

    if (!supplierId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid enquiry ID.",
      });
    }

    const allowedStatuses = ["new", "contacted", "closed"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid enquiry status.",
      });
    }

    const enquiry = await Enquiry.findOneAndUpdate(
      {
        _id: id,
        supplier: supplierId,
      },
      {
        $set: { status, lastActivityAt: new Date() },
      },
      {
        new: true,
        runValidators: true,
      }
    )
      .populate("product", "name slug images price unit city state")
      .populate("assignedTo", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({
        success: false,
        message: "Enquiry not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Enquiry status updated.",
      data: shapeEnquiry(enquiry),
    });
  } catch (error) {
    console.error("Update enquiry status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update enquiry status.",
    });
  }
};

export const addSupplierEnquiryNote = async (req, res) => {
  try {
    const supplierId = req.user?._id || req.user?.id;
    const { id } = req.params;
    const message = String(req.body?.message || "").trim();

    if (!supplierId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
    }
    if (message.length < 2 || message.length > 2000) {
      return res.status(400).json({ success: false, message: "Note must be 2-2000 characters." });
    }

    const note = {
      message,
      authorType: "supplier",
      authorId: supplierId,
      authorName: req.user?.name || req.user?.companyName || "Supplier",
      authorRole: "supplier",
      createdAt: new Date(),
    };

    const enquiry = await Enquiry.findOneAndUpdate(
      { _id: id, supplier: supplierId },
      { $push: { notes: note }, $set: { lastActivityAt: new Date() } },
      { new: true }
    )
      .populate("product", "name slug images price unit city state")
      .populate("assignedTo", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(201).json({ success: true, message: "Note added.", data: shapeEnquiry(enquiry) });
  } catch (error) {
    console.error("Add supplier enquiry note error:", error);
    return res.status(500).json({ success: false, message: "Unable to add note." });
  }
};

/* =====================================================
   ADMIN: LIST ENQUIRIES (role-filtered)
===================================================== */

export const getAllEnquiriesForAdmin = async (req, res) => {
  try {
    const admin = req.admin;
    if (!isStaffAdmin(admin?.role)) {
      return res.status(403).json({ success: false, message: "Admin access required." });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "all").trim().toLowerCase();
    const assignedTo = String(req.query.assignedTo || "").trim();

    const filter = { ...adminEnquiryFilter(admin) };

    if (["new", "contacted", "closed"].includes(status)) {
      filter.status = status;
    }

    if (assignedTo === "unassigned") {
      filter.assignedTo = null;
    } else if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
      // salespeople are already locked to their own assigned enquiries
      if (admin.role !== ROLE_SALESPERSON) {
        filter.assignedTo = assignedTo;
      }
    }

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const searchRegex = new RegExp(escapedSearch, "i");
      filter.$or = [
        { buyerName: searchRegex },
        { buyerPhone: searchRegex },
        { message: searchRegex },
      ];
    }

    const statsFilter = { ...adminEnquiryFilter(admin) };

    const [enquiries, filteredTotal, total, newCount, contactedCount, closedCount] = await Promise.all([
      Enquiry.find(filter)
        .populate("product", "name slug images price unit city state")
        .populate("supplier", "name email phone companyName city state isActive")
        .populate("assignedTo", "name email role")
        .sort({ lastActivityAt: -1, createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      Enquiry.countDocuments(filter),
      Enquiry.countDocuments(statsFilter),
      Enquiry.countDocuments({ ...statsFilter, status: "new" }),
      Enquiry.countDocuments({ ...statsFilter, status: "contacted" }),
      Enquiry.countDocuments({ ...statsFilter, status: "closed" }),
    ]);

    const totalPages = Math.ceil(filteredTotal / limit) || 1;

    return res.status(200).json({
      success: true,
      message: "Enquiries fetched successfully.",
      count: enquiries.length,
      data: enquiries.map(shapeEnquiry),
      stats: { total, new: newCount, contacted: contactedCount, closed: closedCount },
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
    console.error("Get all admin enquiries error:", error);
    return res.status(500).json({ success: false, message: "Unable to load all enquiries." });
  }
};

export const getAdminEnquiryById = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    if (!isStaffAdmin(admin?.role)) {
      return res.status(403).json({ success: false, message: "Admin access required." });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
    }

    const enquiry = await Enquiry.findOne({ _id: id, ...adminEnquiryFilter(admin) })
      .populate("product", "name slug images price unit city state")
      .populate("supplier", "name email phone companyName city state isActive")
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(200).json({ success: true, data: shapeEnquiry(enquiry) });
  } catch (error) {
    console.error("Get admin enquiry detail error:", error);
    return res.status(500).json({ success: false, message: "Unable to load enquiry." });
  }
};

export const updateEnquiryStatusByAdmin = async (req, res) => {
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
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
    }

    const allowedStatuses = ["new", "contacted", "closed"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid enquiry status." });
    }

    const enquiry = await Enquiry.findOneAndUpdate(
      { _id: id, ...adminEnquiryFilter(admin) },
      { $set: { status, lastActivityAt: new Date() } },
      { new: true, runValidators: true }
    )
      .populate("product", "name slug images price unit city state")
      .populate("supplier", "name email phone companyName city state isActive")
      .populate("assignedTo", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(200).json({ success: true, message: "Enquiry status updated.", data: shapeEnquiry(enquiry) });
  } catch (error) {
    console.error("Admin update enquiry status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update enquiry status." });
  }
};

export const assignEnquiry = async (req, res) => {
  try {
    const admin = req.admin;
    const { id } = req.params;
    const { assignedTo } = req.body || {};

    if (!canManageAssignment(admin?.role)) {
      return res.status(403).json({ success: false, message: "Only superadmin can assign enquiries." });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
    }

    const currentEnquiry = await Enquiry.findById(id).select("supplier").lean();
    if (!currentEnquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    let assigneeId = null;
    if (assignedTo !== null && assignedTo !== undefined && assignedTo !== "") {
      if (!mongoose.Types.ObjectId.isValid(String(assignedTo))) {
        return res.status(400).json({ success: false, message: "Invalid assignee ID." });
      }
      const assignee = await Admin.findOne({
        _id: assignedTo,
        isActive: true,
        role: { $in: ASSIGNABLE_ROLES },
      }).select("_id name role supplier");

      if (!assignee) {
        return res.status(404).json({ success: false, message: "Assignee not found or cannot receive enquiries." });
      }

      if (assignee.role === ROLE_SALESPERSON) {
        if (!assignee.supplier) {
          return res.status(400).json({ success: false, message: "This sales person is not linked to a supplier." });
        }
        if (!currentEnquiry.supplier) {
          return res.status(400).json({ success: false, message: "Select a supplier before assigning a sales person." });
        }
        if (String(assignee.supplier) !== String(currentEnquiry.supplier)) {
          return res.status(400).json({ success: false, message: "This sales person does not belong to the enquiry's supplier." });
        }
      }

      assigneeId = assignee._id;
    }

    const enquiry = await Enquiry.findByIdAndUpdate(
      id,
      {
        $set: {
          assignedTo: assigneeId,
          assignedBy: admin._id,
          assignedAt: assigneeId ? new Date() : null,
          lastActivityAt: new Date(),
        },
      },
      { new: true }
    )
      .populate("product", "name slug images price unit city state")
      .populate("supplier", "name email phone companyName city state isActive")
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(200).json({
      success: true,
      message: assigneeId ? "Lead assigned." : "Lead unassigned.",
      data: shapeEnquiry(enquiry),
    });
  } catch (error) {
    console.error("Assign enquiry error:", error);
    return res.status(500).json({ success: false, message: "Unable to assign enquiry." });
  }
};

export const addAdminEnquiryNote = async (req, res) => {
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
      return res.status(400).json({ success: false, message: "Invalid enquiry ID." });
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

    const enquiry = await Enquiry.findOneAndUpdate(
      { _id: id, ...adminEnquiryFilter(admin) },
      { $push: { notes: note }, $set: { lastActivityAt: new Date() } },
      { new: true }
    )
      .populate("product", "name slug images price unit city state")
      .populate("supplier", "name email phone companyName city state isActive")
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    if (!enquiry) {
      return res.status(404).json({ success: false, message: "Enquiry not found." });
    }

    return res.status(201).json({ success: true, message: "Note added.", data: shapeEnquiry(enquiry) });
  } catch (error) {
    console.error("Add admin enquiry note error:", error);
    return res.status(500).json({ success: false, message: "Unable to add note." });
  }
};
