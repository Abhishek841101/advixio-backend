import jwt from "jsonwebtoken";
import Admin from "../models/Admin.js";
import User from "../models/User.js";
import Product from "../models/Product.js";
import { ROLE_SUPPLIER, STAFF_ROLES } from "../constants/roles.js";

export const requireAdminRole = (...roles) => (req, res, next) => {
  const role = req.admin?.role;
  if (!role || !roles.includes(role)) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission to perform this action.",
    });
  }
  next();
};

const adminMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Access denied. Admin token is required.",
      });
    }

    const token = authHeader.split(" ")[1];

    // 1) CRM admin token
    if (process.env.ADMIN_JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.ADMIN_JWT_SECRET);
        if (decoded?.adminId) {
          const admin = await Admin.findById(decoded.adminId);
          if (admin && admin.isActive && STAFF_ROLES.includes(admin.role)) {
            req.admin = admin;
            req.authType = "admin";
            return next();
          }
        }
      } catch {
        // Fall through to marketplace supplier token.
      }
    } else {
      console.error("ADMIN_JWT_SECRET is missing in environment variables.");
    }

    // 2) Marketplace supplier token (lets marketplace suppliers access CRM as supplier)
    if (process.env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded?.userId) {
          const user = await User.findById(decoded.userId).select(
            "_id name email companyName isActive"
          );

          if (user && user.isActive) {
            // Only real marketplace suppliers (users with listed products) get CRM access.
            const hasProducts = await Product.exists({ seller: user._id });
            if (!hasProducts) {
              return res.status(403).json({
                success: false,
                message: "Supplier account with listed products is required for CRM access.",
              });
            }

            req.admin = {
              _id: user._id,
              id: user._id,
              name: user.name || "Supplier",
              email: user.email || "",
              companyName: user.companyName || "",
              role: ROLE_SUPPLIER,
              supplier: user._id,
              isActive: true,
              isMarketplaceUser: true,
            };
            req.authType = "supplier_user";
            return next();
          }
        }
      } catch {
        // Ignore and return unauthorized below.
      }
    }

    return res.status(401).json({
      success: false,
      message: "Invalid or expired session. Please login again.",
    });
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired session. Please login again.",
    });
  }
};

export default adminMiddleware;
