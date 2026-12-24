import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Product from "../models/Product.js";
import cloudinary from "../config/cloudinary.js";



const isValidMobileNumber = (value) => {
  if (typeof value !== "string") return false;

  const trimmed = value.trim();

  if (!/^[0-9+\-\s()]{10,20}$/.test(trimmed)) return false;

  const digits = trimmed.replace(/\D/g, "");

  return digits.length >= 10 && digits.length <= 15;
};

const uploadProfileImage = (buffer) => {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "advixio/profile-images",
        resource_type: "image",
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      }
    );

    stream.end(buffer);
  });
};

export const register = async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      companyName,
      city,
      state,
    } = req.body;

    // Required fields
    if (!name || !email || !password || !phone?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Name, email, mobile number and password are required",
      });
    }

    if (!isValidMobileNumber(phone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid mobile number",
      });
    }

    // Check existing user
    const existingUser = await User.findOne({
      email: email.toLowerCase().trim(),
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create user
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: phone?.trim(),
      password: hashedPassword,
      companyName: companyName?.trim(),
      city: city?.trim(),
      state: state?.trim(),
    });

    // JWT
    const token = jwt.sign(
      {
        userId: user._id.toString(),
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d",
      }
    );

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          companyName: user.companyName,
          city: user.city,
          state: user.state,
        },
        token,
      },
    });
  } catch (error) {
    console.error("Register error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create account",
    });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    // Fetch password explicitly because select:false is set in User model
    const user = await User.findOne({
      email: email.toLowerCase().trim(),
    }).select("+password");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive",
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Generate JWT
    const token = jwt.sign(
      {
        userId: user._id.toString(),
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d",
      }
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          companyName: user.companyName,
          city: user.city,
          state: user.state,
          isEmailVerified: user.isEmailVerified,
          isPhoneVerified: user.isPhoneVerified,
        },
        token,
      },
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to login",
    });
  }
};



// Add these functions inside authController.js

// GET COMPLETE PROFILE
export const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const hasProducts = await Product.exists({ seller: user._id });

    return res.status(200).json({
      success: true,
      data: {
        ...user.toObject(),
        crmAccess: Boolean(hasProducts),
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch profile",
    });
  }
};


// UPDATE PROFILE


export const updateProfile = async (req, res) => {
  try {
    const allowedFields = [
      "name",
      "email", // Added
      "phone",
      "companyName",
      "businessType",
      "gstNumber",
      "businessDescription",
      "address",
      "city",
      "state",
      "pincode",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== "string") {
          return res.status(400).json({
            success: false,
            message: `Invalid value for ${field}`,
          });
        }

        updates[field] = req.body[field].trim();
      }
    }

    // Validate name
    if (updates.name !== undefined && !updates.name) {
      return res.status(400).json({
        success: false,
        message: "Name cannot be empty",
      });
    }

    // =====================================
    // EMAIL UPDATE
    // =====================================

    if (updates.email !== undefined) {
      updates.email = updates.email.toLowerCase().trim();

      if (!updates.email) {
        return res.status(400).json({
          success: false,
          message: "Email cannot be empty",
        });
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(updates.email)) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid email address",
        });
      }

      // Check duplicate email
      const existingEmail = await User.findOne({
        email: updates.email,
        _id: { $ne: req.user._id },
      });

      if (existingEmail) {
        return res.status(409).json({
          success: false,
          message: "This email is already registered",
        });
      }

      // Email changed -> verification reset (no OTP for now)
      if (updates.email !== req.user.email) {
        updates.isEmailVerified = false;
      }
    }

    // =====================================
    // PHONE UPDATE
    // =====================================

    if (updates.phone !== undefined) {
      if (!isValidMobileNumber(updates.phone)) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid mobile number",
        });
      }

      if (updates.phone !== req.user.phone) {
        updates.isPhoneVerified = false;
      }
    }

    // =====================================
    // PROFILE IMAGE
    // =====================================

    if (req.file) {
      const uploadedImage = await uploadProfileImage(
        req.file.buffer
      );

      updates.profileImage = uploadedImage.secure_url;
    }

    // =====================================
    // UPDATE USER
    // =====================================

    const oldCompanyName = String(req.user.companyName || "").trim();
    const oldCity = String(req.user.city || "").trim();
    const oldState = String(req.user.state || "").trim();

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      {
        new: true,
        runValidators: true,
      }
    ).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Keep existing product snapshots in sync with the supplier profile.
    // This prevents old company name/city from showing on product pages/cards.
    try {
      const newCompanyName = String(user.companyName || "").trim();
      const newCity = String(user.city || "").trim();
      const newState = String(user.state || "").trim();

      if (updates.companyName !== undefined && newCompanyName !== oldCompanyName) {
        await Product.updateMany(
          {
            seller: user._id,
            $or: [
              { companyName: oldCompanyName },
              { companyName: "" },
              { companyName: null },
              { companyName: { $exists: false } },
            ],
          },
          { $set: { companyName: newCompanyName } }
        );
      }

      if (updates.city !== undefined && newCity !== oldCity) {
        await Product.updateMany(
          {
            seller: user._id,
            $or: [
              { "location.city": oldCity },
              { "location.city": "" },
              { "location.city": null },
              { "location.city": { $exists: false } },
            ],
          },
          { $set: { "location.city": newCity } }
        );
      }

      if (updates.state !== undefined && newState !== oldState) {
        await Product.updateMany(
          {
            seller: user._id,
            $or: [
              { "location.state": oldState },
              { "location.state": "" },
              { "location.state": null },
              { "location.state": { $exists: false } },
            ],
          },
          { $set: { "location.state": newState } }
        );
      }
    } catch (syncError) {
      console.error("Product profile sync error:", syncError);
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: user,
    });

  } catch (error) {
    console.error("Update profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update profile",
      error: error.message,
    });
  }
};

// CHANGE PASSWORD
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters",
      });
    }

    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        message: "New password must be different",
      });
    }

    const user = await User.findById(req.user._id).select(
      "+password"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const isValid = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!isValid) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Password changed successfully. Please login again.",
    });
  } catch (error) {
    console.error("Change password error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to change password",
    });
  }
};
