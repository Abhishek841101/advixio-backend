
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Admin from "../models/Admin.js";
import User from "../models/User.js";
import mongoose from "mongoose";
import {
  MANAGEABLE_ROLES,
  ROLE_SALESPERSON,
  ROLE_SUPERADMIN,
  ROLE_SUPPLIER,
  STAFF_ROLES,
  SUPPLIER_SCOPED_ROLES,
} from "../constants/roles.js";

// ========================================
// SUPER ADMIN LOGIN
// ========================================

export const adminLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
    }

    if (!process.env.ADMIN_JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Admin authentication is not configured.",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const admin = await Admin.findOne({
      email: normalizedEmail,
    }).select("+password");

    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    if (!admin.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your admin account is inactive.",
      });
    }

    const isPasswordCorrect = await bcrypt.compare(
      password,
      admin.password
    );

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    if (!STAFF_ROLES.includes(admin.role)) {
      return res.status(403).json({
        success: false,
        message: "Admin access required.",
      });
    }

    const token = jwt.sign(
      {
        adminId: admin._id,
        role: admin.role,
      },
      process.env.ADMIN_JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    admin.lastLogin = new Date();
    await admin.save();

    return res.status(200).json({
      success: true,
      message: "Admin login successful.",
      token,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        supplier: admin.supplier || null,
        lastLogin: admin.lastLogin,
      },
    });
  } catch (error) {
    console.error("Admin Login Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error during admin login.",
    });
  }
};

// ========================================
// GET LOGGED-IN ADMIN PROFILE
// ========================================

export const getAdminProfile = async (req, res) => {
  try {
    // Marketplace supplier accessing CRM via user token.
    if (req.admin?.isMarketplaceUser) {
      const user = await User.findById(req.admin._id).select(
        "_id name email companyName isActive createdAt"
      );

      if (!user || !user.isActive) {
        return res.status(404).json({
          success: false,
          message: "Account not found.",
        });
      }

      return res.status(200).json({
        success: true,
        admin: {
          id: user._id,
          name: user.companyName || user.name || "Supplier",
          email: user.email || "",
          role: "supplier",
          supplier: {
            _id: user._id,
            name: user.name || "",
            companyName: user.companyName || "",
          },
          isActive: true,
          lastLogin: null,
          createdAt: user.createdAt,
          isMarketplaceUser: true,
        },
      });
    }

    const admin = await Admin.findById(req.admin._id).populate(
      "supplier",
      "name email companyName city state"
    );

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found.",
      });
    }

    return res.status(200).json({
      success: true,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        supplier: admin.supplier || null,
        isActive: admin.isActive,
        lastLogin: admin.lastLogin,
        createdAt: admin.createdAt,
      },
    });
  } catch (error) {
    console.error("Get Admin Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch admin profile.",
    });
  }
};

// ========================================
// CHANGE ADMIN PASSWORD
// ========================================

export const changeAdminPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required.",
      });
    }

    if (newPassword.length < 12) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 12 characters long.",
      });
    }

    // Marketplace suppliers change their password from the marketplace profile,
    // but allow the same flow here so CRM password change never fails with "Admin not found".
    if (req.admin?.isMarketplaceUser) {
      const user = await User.findById(req.admin._id).select("+password");
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "Account not found.",
        });
      }

      const isPasswordCorrect = await bcrypt.compare(
        currentPassword,
        user.password
      );
      if (!isPasswordCorrect) {
        return res.status(400).json({
          success: false,
          message: "Current password is incorrect.",
        });
      }

      user.password = await bcrypt.hash(newPassword, 12);
      await user.save();

      return res.status(200).json({
        success: true,
        message: "Password changed successfully. Please login again.",
      });
    }

    const admin = await Admin.findById(req.admin._id).select("+password");

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found.",
      });
    }

    const isPasswordCorrect = await bcrypt.compare(
      currentPassword,
      admin.password
    );

    if (!isPasswordCorrect) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    admin.password = await bcrypt.hash(newPassword, 12);

    await admin.save();

    return res.status(200).json({
      success: true,
      message: "Admin password changed successfully. Please login again.",
    });
  } catch (error) {
    console.error("Change Admin Password Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to change admin password.",
    });
  }
};


// ========================================
// TEAM / ROLE MANAGEMENT (Super Admin only)
// ========================================

export const listAdminUsers = async (req, res) => {
  try {
    const role = req.admin?.role;
    const isSuperadmin = role === ROLE_SUPERADMIN;
    const isSupplier = role === ROLE_SUPPLIER;
    const supplierId = req.admin?.supplier?._id || req.admin?.supplier || null;

    if (!isSuperadmin && !isSupplier) {
      return res.status(403).json({ success: false, message: "You do not have permission to view team members." });
    }

    if (isSupplier && !supplierId) {
      return res.status(400).json({ success: false, message: "Supplier account is not linked to a supplier." });
    }

    const filter = isSuperadmin ? {} : { supplier: supplierId, role: ROLE_SALESPERSON, isActive: true };

    const admins = await Admin.find(filter)
      .select("name email role supplier isActive lastLogin createdAt")
      .populate("supplier", "name email companyName city state")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, data: admins });
  } catch (error) {
    console.error("List admin users error:", error);
    return res.status(500).json({ success: false, message: "Unable to load team members." });
  }
};

// Lightweight employee list for lead filtering (does not expose team management).
export const listEmployeeOptions = async (req, res) => {
  try {
    const role = req.admin?.role;
    const isSuperadmin = role === ROLE_SUPERADMIN;
    const isSupplier = role === ROLE_SUPPLIER;

    if (!isSuperadmin && !isSupplier) {
      return res.status(403).json({ success: false, message: "You do not have permission to view employees." });
    }

    const supplierId = req.admin?.supplier?._id || req.admin?.supplier || null;
    if (isSupplier && !supplierId) {
      return res.status(400).json({ success: false, message: "Supplier account is not linked to a supplier." });
    }

    const filter = {
      role: ROLE_SALESPERSON,
      isActive: true,
      ...(isSupplier ? { supplier: supplierId } : {}),
    };

    const employees = await Admin.find(filter)
      .select("name email role supplier isActive")
      .populate("supplier", "name companyName")
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({ success: true, data: employees });
  } catch (error) {
    console.error("List employee options error:", error);
    return res.status(500).json({ success: false, message: "Unable to load employees." });
  }
};

export const createAdminUser = async (req, res) => {
  try {
    if (req.admin?.role !== ROLE_SUPERADMIN) {
      return res.status(403).json({ success: false, message: "Only superadmin can manage the CRM team." });
    }

    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").toLowerCase().trim();
    const password = String(req.body?.password || "");
    const role = String(req.body?.role || ROLE_SALESPERSON).trim();

    if (name.length < 2) {
      return res.status(400).json({ success: false, message: "Name is required." });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: "Valid email is required." });
    }
    if (password.length < 12) {
      return res.status(400).json({ success: false, message: "Password must be at least 12 characters." });
    }
    if (!MANAGEABLE_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Only supplier and salesperson roles can be created here. Superadmin is managed on the server.",
      });
    }

    let supplierId = null;

    if (SUPPLIER_SCOPED_ROLES.includes(role)) {
      const supplierValue = String(req.body?.supplier || "").trim();
      if (!supplierValue || !mongoose.Types.ObjectId.isValid(supplierValue)) {
        const label = role === ROLE_SUPPLIER ? "supplier account" : "supplier for the sales person";
        return res.status(400).json({ success: false, message: `Select a ${label}.` });
      }

      const supplier = await User.findOne({
        _id: supplierValue,
        isActive: true,
      }).select("_id name");

      if (!supplier) {
        return res.status(404).json({ success: false, message: "Supplier not found." });
      }

      supplierId = supplier._id;
    }

    const existing = await Admin.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ success: false, message: "An admin with this email already exists." });
    }

    const hashed = await bcrypt.hash(password, 12);
    const admin = await Admin.create({
      name,
      email,
      password: hashed,
      role,
      supplier: supplierId,
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      message: "Team member created.",
      data: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        supplier: supplierId,
        isActive: admin.isActive,
      },
    });
  } catch (error) {
    console.error("Create admin user error:", error);
    return res.status(500).json({ success: false, message: "Unable to create team member." });
  }
};

export const updateAdminUser = async (req, res) => {
  try {
    if (req.admin?.role !== ROLE_SUPERADMIN) {
      return res.status(403).json({ success: false, message: "Only superadmin can manage the CRM team." });
    }

    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, message: "Invalid admin ID." });

    const target = await Admin.findById(id);
    if (!target) {
      return res.status(404).json({ success: false, message: "Team member not found." });
    }

    const updates = {};

    if (typeof req.body?.name === "string") updates.name = req.body.name.trim();

    if (typeof req.body?.role === "string") {
      if (!MANAGEABLE_ROLES.includes(req.body.role)) {
        return res.status(400).json({
          success: false,
          message: "Only supplier and salesperson roles can be assigned here. Superadmin is managed on the server.",
        });
      }
      updates.role = req.body.role;
    }

    const finalRole = updates.role || target.role;

    if (Object.prototype.hasOwnProperty.call(req.body || {}, "supplier")) {
      const supplierValue = req.body.supplier;
      if (supplierValue === null || supplierValue === "") {
        updates.supplier = null;
      } else {
        const value = String(supplierValue).trim();
        if (!mongoose.Types.ObjectId.isValid(value)) {
          return res.status(400).json({ success: false, message: "Invalid supplier." });
        }
        const supplier = await User.findOne({ _id: value, isActive: true }).select("_id");
        if (!supplier) {
          return res.status(404).json({ success: false, message: "Supplier not found." });
        }
        updates.supplier = supplier._id;
      }
    }

    if (SUPPLIER_SCOPED_ROLES.includes(finalRole)) {
      const finalSupplier =
        updates.supplier !== undefined ? updates.supplier : target.supplier;
      if (!finalSupplier) {
        return res.status(400).json({ success: false, message: "Select a supplier for this account." });
      }
    } else if (finalRole === ROLE_SUPERADMIN) {
      updates.supplier = null;
    }

    if (typeof req.body?.isActive === "boolean") {
      if (String(req.admin._id) === String(id) && req.body.isActive === false) {
        return res.status(400).json({ success: false, message: "You cannot deactivate your own account." });
      }
      if (target.role === ROLE_SUPERADMIN && req.body.isActive === false) {
        const activeSuperadmins = await Admin.countDocuments({
          role: ROLE_SUPERADMIN,
          isActive: true,
        });
        if (activeSuperadmins <= 1) {
          return res.status(400).json({ success: false, message: "You cannot deactivate the only active superadmin." });
        }
      }
      updates.isActive = req.body.isActive;
    }

    if (typeof req.body?.password === "string" && req.body.password.trim()) {
      if (req.body.password.trim().length < 12) {
        return res.status(400).json({ success: false, message: "Password must be at least 12 characters." });
      }
      updates.password = await bcrypt.hash(req.body.password.trim(), 12);
    }

    const admin = await Admin.findByIdAndUpdate(id, { $set: updates }, { new: true })
      .select("name email role supplier isActive lastLogin createdAt")
      .populate("supplier", "name email companyName city state");

    return res.status(200).json({ success: true, message: "Team member updated.", data: admin });
  } catch (error) {
    console.error("Update admin user error:", error);
    return res.status(500).json({ success: false, message: "Unable to update team member." });
  }
};
