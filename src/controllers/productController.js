import mongoose from "mongoose";
import zlib from "node:zlib";
import { promisify } from "node:util";

const gunzipBuffer = promisify(zlib.gunzip);
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import User from "../models/User.js";
import BulkUploadJob from "../models/BulkUploadJob.js";
import XLSX from "xlsx";
import cloudinary from "../config/cloudinary.js";
import streamifier from "streamifier";
// ==========================================
// CREATE SLUG
// ==========================================


const uploadToCloudinary = (buffer) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "advixio/products",
        resource_type: "image",
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        if (!result?.secure_url) {
          return reject(
            new Error("Cloudinary image upload failed")
          );
        }

        resolve(result.secure_url);
      }
    );

    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
};
const createSlug = (text) => {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

// ==========================================
// RESOLVE CATEGORY
// ==========================================
// Frontend can send:
// "industrial-machinery"
// OR MongoDB ObjectId
//
// If category slug does not exist,
// it will automatically create Category.
// ==========================================

const resolveCategory = async (categoryValue) => {
  if (!categoryValue) {
    throw new Error("Category is required");
  }

  const value = String(categoryValue).trim();

  // ------------------------------------------
  // 1. Try MongoDB ObjectId
  // ------------------------------------------

  if (mongoose.Types.ObjectId.isValid(value)) {
    const categoryById =
      await Category.findById(value);

    if (categoryById) {
      return categoryById;
    }
  }

  // ------------------------------------------
  // 2. Try category slug
  // ------------------------------------------

  const slug = createSlug(value);

  let category =
    await Category.findOne({ slug });

  // ------------------------------------------
  // 3. Automatically create category
  // ------------------------------------------

  if (!category) {
    const categoryName = value
      .replace(/-/g, " ")
      .replace(/\b\w/g, (char) =>
        char.toUpperCase()
      );

    try {
      category =
        await Category.create({
          name: categoryName,
          slug,
          description:
            `${categoryName} products`,
          image: "",
          icon: "",
          isActive: true,
          sortOrder: 0,
        });

      console.log(
        "NEW CATEGORY CREATED:",
        category.name
      );

      console.log(
        "NEW CATEGORY ID:",
        category._id
      );

    } catch (error) {

      // Handle duplicate category creation
      // in case two requests arrive together.

      if (error.code === 11000) {
        category =
          await Category.findOne({ slug });

        if (!category) {
          throw error;
        }
      } else {
        throw error;
      }
    }
  }

  return category;
};

// ==========================================
// PARSE ARRAY FIELD
// ==========================================

const parseArrayField = (
  field,
  fieldName
) => {

  if (
    field === undefined ||
    field === null ||
    field === ""
  ) {
    return [];
  }

  if (Array.isArray(field)) {
    return field;
  }

  if (typeof field === "string") {
    try {

      const parsed =
        JSON.parse(field);

      if (!Array.isArray(parsed)) {
        throw new Error(
          `${fieldName} must be an array`
        );
      }

      return parsed;

    } catch (error) {

      throw new Error(
        `Invalid ${fieldName.toLowerCase()} format`
      );
    }
  }

  throw new Error(
    `${fieldName} must be an array`
  );
};

// ==========================================
// CLEAN SPECIFICATIONS
// ==========================================

const cleanSpecifications = (
  specifications
) => {

  if (!Array.isArray(specifications)) {
    return [];
  }

  return specifications
    .filter((item) => {
      return (
        item &&
        typeof item === "object" &&
        item.label !== undefined &&
        item.value !== undefined
      );
    })
    .map((item) => ({
      label:
        String(item.label).trim(),

      value:
        String(item.value).trim(),
    }))
    .filter((item) => {
      return (
        item.label !== "" &&
        item.value !== ""
      );
    });
};

// ==========================================
// CLEAN CUSTOM FIELDS
// ==========================================

const cleanCustomFields = (
  customFields
) => {

  if (!Array.isArray(customFields)) {
    return [];
  }

  return customFields
    .filter((item) => {
      return (
        item &&
        typeof item === "object" &&
        item.name !== undefined &&
        item.value !== undefined
      );
    })
    .map((item) => ({
      name:
        String(item.name).trim(),

      value:
        String(item.value).trim(),
    }))
    .filter((item) => {
      return (
        item.name !== "" &&
        item.value !== ""
      );
    });
};

// ==========================================
// CREATE PRODUCT
// ==========================================


export const createProduct = async (req, res) => {
  try {
    console.log("\n========================================");
    console.log("CREATE PRODUCT");
    console.log("========================================");
    console.log("BODY:", req.body);
    console.log("FILES:", req.files?.length || 0);

    // ==========================================
    // BODY
    // ==========================================

    const {
      name,
      shortDescription,
      description,
      category,
      subcategory,
      brand,
      model,
      price,
      unit,
      specifications,
      customFields,
      companyName,
      location,
    } = req.body;

    // ==========================================
    // DEBUG CUSTOM FIELDS
    // ==========================================

    console.log("\n========== CUSTOM FIELDS RAW ==========");
    console.log("customFields:", customFields);
    console.log("typeof customFields:", typeof customFields);
    console.log("Array.isArray:", Array.isArray(customFields));

    // ==========================================
    // BASIC VALIDATION
    // ==========================================

    const cleanName = String(name ?? "")
      .trim()
      .replace(/\s+/g, " ");

    if (!cleanName) {
      return res.status(400).json({
        success: false,
        message: "Product name is required",
      });
    }

    if (!category) {
      return res.status(400).json({
        success: false,
        message: "Category is required",
      });
    }

    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    // ==========================================
    // NORMALIZED NAME + DUPLICATE CHECK
    // ==========================================

    const normalizedName = cleanName.toLowerCase();

    const duplicateProduct = await Product.findOne({
      normalizedName,
    }).select("_id name");

    if (duplicateProduct) {
      return res.status(409).json({
        success: false,
        message:
          "Product name already exists. Please use a unique product name.",
      });
    }

    // ==========================================
    // CATEGORY RESOLVE
    // ==========================================

    let categoryExists;

    try {
      categoryExists = await resolveCategory(category);
    } catch (error) {
      console.error("CATEGORY ERROR:", error);

      return res.status(400).json({
        success: false,
        message: error.message || "Failed to resolve category",
      });
    }

    if (!categoryExists) {
      return res.status(400).json({
        success: false,
        message: "Invalid category",
      });
    }

    console.log("CATEGORY NAME:", categoryExists.name);
    console.log("CATEGORY ID:", categoryExists._id);
    console.log("CATEGORY SLUG:", categoryExists.slug);

    // ==========================================
    // IMAGES
    // ==========================================

    const uploadedFiles = req.files || [];

    if (uploadedFiles.length > 3) {
      return res.status(400).json({
        success: false,
        message: "You can upload maximum 3 images",
      });
    }

    // Middleware uses memory storage, so upload each buffer to
    // Cloudinary (same approach as updateProduct) instead of
    // relying on a non-existent file.path.
    let imageUrls = [];

    try {
      imageUrls = await Promise.all(
        uploadedFiles.map(async (file) => {
          if (
            !Buffer.isBuffer(file.buffer) ||
            !file.mimetype?.startsWith("image/")
          ) {
            throw new Error("Uploaded image is invalid");
          }

          return uploadToCloudinary(file.buffer);
        })
      );
    } catch (error) {
      return res.status(400).json({
        success: false,
        message:
          error.message || "Image upload failed",
      });
    }

    // ==========================================
    // UNIQUE SEO SLUG
    // ==========================================

    const baseSlug = createSlug(cleanName);

    if (!baseSlug) {
      return res.status(400).json({
        success: false,
        message: "Unable to generate product URL from this name",
      });
    }

    let slug = baseSlug;
    let slugAttempt = 0;

    // Check for an existing slug.
    // The database unique index remains the final protection
    // against concurrent requests.
    while (await Product.exists({ slug })) {
      slugAttempt += 1;

      slug = `${baseSlug}-${Date.now()}-${slugAttempt}`;
    }

    // ==========================================
    // LOCATION
    // ==========================================

    let productLocation = {
      city: req.user?.city || "",
      state: req.user?.state || "",
      country: "India",
    };

    if (location !== undefined && location !== null && location !== "") {
      try {
        const parsedLocation =
          typeof location === "string"
            ? JSON.parse(location)
            : location;

        if (
          typeof parsedLocation !== "object" ||
          Array.isArray(parsedLocation)
        ) {
          return res.status(400).json({
            success: false,
            message: "Location must be a valid object",
          });
        }

        productLocation = {
          city: parsedLocation.city || "",
          state: parsedLocation.state || "",
          country: parsedLocation.country || "India",
        };
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: "Invalid location data",
        });
      }
    }

    // ==========================================
    // SPECIFICATIONS
    // ==========================================

    let parsedSpecifications = [];

    try {
      parsedSpecifications = parseArrayField(
        specifications,
        "Specifications"
      );

      parsedSpecifications = cleanSpecifications(
        parsedSpecifications
      );
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: error.message || "Invalid specifications",
      });
    }

    // ==========================================
    // CUSTOM FIELDS
    // ==========================================

    let parsedCustomFields = [];

    try {
      parsedCustomFields = parseArrayField(
        customFields,
        "Custom fields"
      );

      parsedCustomFields = cleanCustomFields(
        parsedCustomFields
      );
    } catch (error) {
      console.error("CUSTOM FIELD PARSE ERROR:", error);

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid custom fields",
      });
    }

    // ==========================================
    // PRICE
    // ==========================================

    let parsedPrice;

    if (
      price !== undefined &&
      price !== null &&
      price !== ""
    ) {
      parsedPrice = Number(price);

      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({
          success: false,
          message: "Price must be a valid non-negative number",
        });
      }
    }

    // ==========================================
    // PRODUCT DATA
    // ==========================================

    const productData = {
      name: cleanName,
      normalizedName,
      slug,

      shortDescription:
        typeof shortDescription === "string"
          ? shortDescription.trim()
          : "",

      description:
        typeof description === "string"
          ? description.trim()
          : "",

      category: categoryExists._id,

      subcategory:
        typeof subcategory === "string"
          ? subcategory.trim()
          : "",

      brand:
        typeof brand === "string"
          ? brand.trim()
          : "",

      model:
        typeof model === "string"
          ? model.trim()
          : "",

      price: parsedPrice,

      unit:
        typeof unit === "string" && unit.trim()
          ? unit.trim()
          : "Piece",

      images: imageUrls,

      specifications: parsedSpecifications,

      customFields: parsedCustomFields,

      seller: req.user._id,

      companyName:
        (typeof companyName === "string"
          ? companyName.trim()
          : "") ||
        req.user?.companyName ||
        "",

      location: productLocation,
    };

    console.log("\n========== PRODUCT DATA BEFORE CREATE ==========");
    console.log(JSON.stringify(productData, null, 2));

    // ==========================================
    // CREATE PRODUCT
    // ==========================================

    const product = await Product.create(productData);

    console.log("PRODUCT CREATED:", product._id);

    // ==========================================
    // FETCH SAVED PRODUCT
    // ==========================================

    const savedProduct = await Product.findById(product._id)
      .populate("category", "name slug")
      .populate(
        "seller",
        "name email phone companyName city state"
      );

    if (!savedProduct) {
      return res.status(500).json({
        success: false,
        message: "Product was created but could not be fetched",
      });
    }

    // ==========================================
    // RESPONSE
    // ==========================================

    const responseProduct = savedProduct.toObject();

    responseProduct.customFields =
      responseProduct.customFields || [];

    responseProduct.specifications =
      responseProduct.specifications || [];

    responseProduct.images =
      responseProduct.images || [];

    return res.status(201).json({
      success: true,
      message: "Product listed successfully",
      data: responseProduct,
    });
  } catch (error) {
    console.error("\n========================================");
    console.error("CREATE PRODUCT ERROR");
    console.error("========================================");
    console.error("Name:", error.name);
    console.error("Message:", error.message);
    console.error(error);

    // ==========================================
    // DUPLICATE KEY ERROR
    // ==========================================

    if (error.code === 11000) {
      const duplicateField = Object.keys(
        error.keyPattern || {}
      )[0];

      let message = "A duplicate value already exists.";

      if (duplicateField === "normalizedName") {
        message =
          "Product name already exists. Please use a unique product name.";
      } else if (duplicateField === "slug") {
        message =
          "Product URL conflict. Please try creating the product again.";
      }

      return res.status(409).json({
        success: false,
        message,
      });
    }

    // ==========================================
    // VALIDATION ERROR
    // ==========================================

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    // ==========================================
    // SERVER ERROR
    // ==========================================

    return res.status(500).json({
      success: false,
      message: "Failed to create product",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
};


// ==========================================
// GET MY PRODUCTS
// ==========================================

export const getMyProducts = async (
  req,
  res
) => {

  try {

    const products =
      await Product.find({
        seller:
          req.user._id,
      })
        .populate(
          "category",
          "name slug"
        )
        .populate(
  "seller",
  "name email phone companyName city state"
)
        .sort({
          createdAt: -1,
        });

    return res.status(200).json({

      success: true,

      count:
        products.length,

      data:
        products,
    });

  } catch (error) {

    console.error(
      "Get my products error:",
      error
    );

    return res.status(500).json({

      success: false,

      message:
        "Failed to fetch your products",
    });
  }
};

// ==========================================
// GET ALL PRODUCTS (PUBLIC LIST + HELPERS)
// ==========================================

// Escape user input before using it inside a RegExp.
const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Parse an integer query param. Non-numeric or below-min values
// fall back to the provided default; values above max are clamped.
const clampInt = (value, fallback, min, max) => {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed < min) {
    return fallback;
  }

  return Math.min(parsed, max);
};

// Base64 data-URI images are extremely large and must never be
// returned by the public list endpoint.
const isDataUriImage = (image) =>
  typeof image === "string" &&
  image.trim().toLowerCase().startsWith("data:");

const CARD_VIEW_SELECT = [
  "name",
  "slug",
  "shortDescription",
  "price",
  "unit",
  "images",
  "category",
  "companyName",
  "location.city",
  "location.state",
  "isFeatured",
  "createdAt",
].join(" ");

const CARD_SELLER_SELECT = "companyName city state";

const PRODUCT_LIST_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  popular: { isFeatured: -1, views: -1, createdAt: -1 },
};

const toCardView = (product) => {
  const rawImages =
    Array.isArray(product.images) ? product.images : [];

  // Only the first usable image is returned, and data URIs are skipped.
  const firstImage = rawImages.find(
    (image) =>
      typeof image === "string" &&
      image.trim() !== "" &&
      !isDataUriImage(image)
  );

  return {
    _id: product._id,
    name: product.name,
    slug: product.slug,
    shortDescription:
      typeof product.shortDescription === "string"
        ? product.shortDescription.slice(0, 160)
        : "",
    price: product.price,
    unit: product.unit,
    images: firstImage ? [firstImage] : [],
    category: product.category
      ? {
          name: product.category.name,
          slug: product.category.slug,
        }
      : null,
    companyName: product.companyName || "",
    location: {
      city: product.location?.city || "",
      state: product.location?.state || "",
    },
    seller: product.seller
      ? {
          companyName: product.seller.companyName || "",
          city: product.seller.city || "",
          state: product.seller.state || "",
        }
      : null,
    isFeatured: Boolean(product.isFeatured),
    createdAt: product.createdAt,
  };
};

export const getProducts = async (
  req,
  res
) => {

  try {

    // ------------------------------------------
    // PAGINATION (defaults are safe, invalid values fall back)
    // ------------------------------------------

    const page =
      clampInt(req.query.page, 1, 1, Number.MAX_SAFE_INTEGER);

    const limit =
      clampInt(req.query.limit, 24, 1, 100);

    const skip =
      (page - 1) * limit;

    // ------------------------------------------
    // VIEW + SORT
    // ------------------------------------------

    const view =
      String(req.query.view || "card").toLowerCase() === "full"
        ? "full"
        : "card";

    const sortKey =
      String(req.query.sort || "").toLowerCase();

    const sort =
      PRODUCT_LIST_SORTS[sortKey] || PRODUCT_LIST_SORTS.newest;

    // ------------------------------------------
    // FILTERS (existing public rule: only active products)
    // ------------------------------------------

    const filter = {
      status: "active",
    };

    // Category filter accepts either an ObjectId or a category slug.
    const rawCategory =
      typeof req.query.category === "string"
        ? req.query.category.trim()
        : "";

    if (rawCategory) {

      if (mongoose.Types.ObjectId.isValid(rawCategory)) {
        filter.category = rawCategory;
      } else {
        const category = await Category.findOne({
          slug: rawCategory.toLowerCase(),
        })
          .select("_id")
          .lean();

        // Unknown slug -> match nothing instead of returning everything.
        filter.category =
          category?._id || new mongoose.Types.ObjectId();
      }
    }

    // Text search across the public-facing fields.
    const rawSearch =
      typeof req.query.search === "string"
        ? req.query.search.trim().slice(0, 100)
        : "";

    if (rawSearch) {
      const searchRegex = new RegExp(escapeRegex(rawSearch), "i");

      filter.$or = [
        { name: searchRegex },
        { shortDescription: searchRegex },
        { description: searchRegex },
        { brand: searchRegex },
        { model: searchRegex },
        { subcategory: searchRegex },
        { companyName: searchRegex },
      ];
    }

    // ------------------------------------------
    // QUERY (filter/sort/paginate in MongoDB)
    // ------------------------------------------

    let query;

    if (view === "full") {
      // Full view keeps the complete product document but never
      // exposes private seller contact fields (email/phone).
      query = Product.find(filter)
        .populate("category", "name slug")
        .populate("seller", "name companyName city state")
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean();
    } else {
      query = Product.find(filter)
        .select(CARD_VIEW_SELECT)
        .populate("category", "name slug")
        .populate("seller", CARD_SELLER_SELECT)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean();
    }

    const [products, total] = await Promise.all([
      query,
      Product.countDocuments(filter),
    ]);

    const data =
      view === "full" ? products : products.map(toCardView);

    const pages =
      total > 0 ? Math.ceil(total / limit) : 0;

    // Cache the public list briefly; allow stale content while
    // revalidating in the background.
    res.set(
      "Cache-Control",
      "public, max-age=60, stale-while-revalidate=300"
    );

    return res.status(200).json({

      success: true,

      count:
        data.length,

      total,

      page,

      pages,

      data,
    });

  } catch (error) {

    console.error(
      "Get products error:",
      error
    );

    return res.status(500).json({

      success: false,

      message:
        "Failed to fetch products",
    });
  }
};

// ==========================================
// GET SINGLE PRODUCT BY SLUG
// ==========================================

export const getProductBySlug =
  async (
    req,
    res
  ) => {

    try {

      const product =
        await Product.findOne({
          slug:
            req.params.slug,

          status:
            "active",
        })
          .populate(
            "category",
            "name slug"
          )
          .populate(
            "seller",
            "name email phone companyName city state"
          );

      if (!product) {

        return res.status(404).json({

          success: false,

          message:
            "Product not found",
        });
      }

      return res.status(200).json({

        success: true,

        data:
          product,
      });

    } catch (error) {

      console.error(
        "Get product error:",
        error
      );

      return res.status(500).json({

        success: false,

        message:
          "Failed to fetch product",
      });
    }
  };

// ==========================================
// UPDATE PRODUCT
// ==========================================


export const updateProduct = async (req, res) => {
  try {
    console.log("\n========================================");
    console.log("UPDATE PRODUCT");
    console.log("========================================");
    console.log("Product ID:", req.params.id);
    console.log("BODY:", req.body);
    console.log("FILES:", req.files?.length || 0);

    // ==========================================
    // FIND PRODUCT
    // ==========================================

    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // ==========================================
    // OWNER CHECK
    // ==========================================

    if (
      !product.seller ||
      product.seller.toString() !== req.user?._id?.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only edit your own products",
      });
    }

    // ==========================================
    // BASIC FIELDS
    // ==========================================

    const {
      name,
      shortDescription,
      description,
      category,
      subcategory,
      brand,
      model,
      price,
      unit,
      companyName,
      location,
    } = req.body;

    // ==========================================
    // NAME + NORMALIZED NAME
    // ==========================================

    if (name !== undefined) {
      const cleanName = String(name)
        .trim()
        .replace(/\s+/g, " ");

      if (!cleanName) {
        return res.status(400).json({
          success: false,
          message: "Product name is required",
        });
      }

      const normalizedName = cleanName.toLowerCase();

      // Prevent duplicate names, ignoring case and extra spaces.
      const duplicateProduct = await Product.findOne({
        normalizedName,
        _id: { $ne: product._id },
      }).select("_id name");

      if (duplicateProduct) {
        return res.status(409).json({
          success: false,
          message:
            "Product name already exists. Please use a unique product name.",
        });
      }

      product.name = cleanName;
      product.normalizedName = normalizedName;
    } else if (!product.normalizedName && product.name) {
      // Backward compatibility for records created before this field.
      product.normalizedName = String(product.name)
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
    }

    // IMPORTANT:
    // Keep product.slug unchanged during an edit.
    // This preserves the existing product URL.

    // ==========================================
    // SHORT DESCRIPTION
    // ==========================================

    if (shortDescription !== undefined) {
      product.shortDescription =
        typeof shortDescription === "string"
          ? shortDescription.trim()
          : "";
    }

    // ==========================================
    // DESCRIPTION
    // ==========================================

    if (description !== undefined) {
      product.description =
        typeof description === "string"
          ? description.trim()
          : "";
    }

    // ==========================================
    // CATEGORY
    // ==========================================

    if (category !== undefined) {
      try {
        const categoryExists = await resolveCategory(category);

        if (!categoryExists) {
          return res.status(400).json({
            success: false,
            message: "Invalid category",
          });
        }

        product.category = categoryExists._id;

        console.log("UPDATED CATEGORY:", categoryExists.name);
        console.log("UPDATED CATEGORY ID:", categoryExists._id);
        console.log("UPDATED CATEGORY SLUG:", categoryExists.slug);
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: error.message || "Failed to update category",
        });
      }
    }

    // ==========================================
    // SUBCATEGORY
    // ==========================================

    if (subcategory !== undefined) {
      product.subcategory =
        typeof subcategory === "string"
          ? subcategory.trim()
          : "";
    }

    // ==========================================
    // BRAND
    // ==========================================

    if (brand !== undefined) {
      product.brand =
        typeof brand === "string" ? brand.trim() : "";
    }

    // ==========================================
    // MODEL
    // ==========================================

    if (model !== undefined) {
      product.model =
        typeof model === "string" ? model.trim() : "";
    }

    // ==========================================
    // PRICE
    // ==========================================

    if (price !== undefined) {
      if (price === "" || price === null) {
        product.price = undefined;
      } else {
        const parsedPrice = Number(price);

        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
          return res.status(400).json({
            success: false,
            message: "Price must be a valid non-negative number",
          });
        }

        product.price = parsedPrice;
      }
    }

    // ==========================================
    // UNIT
    // ==========================================

    if (unit !== undefined) {
      product.unit =
        typeof unit === "string" && unit.trim()
          ? unit.trim()
          : "Piece";
    }

    // ==========================================
    // COMPANY NAME
    // ==========================================

    if (companyName !== undefined) {
      product.companyName =
        typeof companyName === "string"
          ? companyName.trim()
          : "";
    }

    // ==========================================
    // SPECIFICATIONS
    // ==========================================

    if (req.body.specifications !== undefined) {
      try {
        let specifications = parseArrayField(
          req.body.specifications,
          "Specifications"
        );

        specifications = cleanSpecifications(specifications);
        product.specifications = specifications;
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: error.message || "Invalid specifications",
        });
      }
    }

    // ==========================================
    // CUSTOM FIELDS
    // ==========================================

    if (req.body.customFields !== undefined) {
      try {
        let customFields = parseArrayField(
          req.body.customFields,
          "Custom fields"
        );

        customFields = cleanCustomFields(customFields);
        product.customFields = customFields;
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: error.message || "Invalid custom fields",
        });
      }
    }

    // ==========================================
    // LOCATION
    // ==========================================

    if (location !== undefined) {
      try {
        const parsedLocation =
          typeof location === "string"
            ? JSON.parse(location)
            : location;

        if (
          parsedLocation !== null &&
          (typeof parsedLocation !== "object" ||
            Array.isArray(parsedLocation))
        ) {
          return res.status(400).json({
            success: false,
            message: "Location must be a valid object",
          });
        }

        product.location = parsedLocation;
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: "Invalid location data",
        });
      }
    }

    // ==========================================
    // IMAGES
    // ==========================================

    // ==========================================
// IMAGES
// Existing images + new uploaded images
// ==========================================

// ==========================================
// IMAGES
// Existing images + new uploaded images
// ==========================================

if (req.body.imageManifest !== undefined) {
  try {
    const imageManifest =
      typeof req.body.imageManifest === "string"
        ? JSON.parse(req.body.imageManifest)
        : req.body.imageManifest;

    if (!Array.isArray(imageManifest)) {
      throw new Error("Invalid image manifest");
    }

    const uploadedFiles = req.files || [];

    const existingProductImages = Array.isArray(product.images)
      ? product.images
      : [];

    if (imageManifest.length > 10) {
      throw new Error("Maximum 10 product images allowed");
    }

    const finalImages = [];
    const referencedFileIndexes = [];

    for (const item of imageManifest) {
      if (!item || typeof item !== "object") {
        throw new Error("Invalid image entry");
      }

      // EXISTING IMAGE
      if (item.type === "existing") {
        if (
          typeof item.url !== "string" ||
          !existingProductImages.includes(item.url)
        ) {
          throw new Error("Invalid existing product image");
        }

        finalImages.push(item.url);
        continue;
      }

      // NEW IMAGE
      // NEW IMAGE
if (item.type === "new") {
  const fileIndex = Number(item.fileIndex);

  if (
    !Number.isInteger(fileIndex) ||
    fileIndex < 0 ||
    fileIndex >= uploadedFiles.length
  ) {
    throw new Error("Invalid uploaded image reference");
  }

  if (referencedFileIndexes.includes(fileIndex)) {
    throw new Error("Duplicate uploaded image reference");
  }

  const uploadedImage = uploadedFiles[fileIndex];

  if (
    !uploadedImage ||
    !Buffer.isBuffer(uploadedImage.buffer) ||
    !uploadedImage.mimetype?.startsWith("image/")
  ) {
    throw new Error("Uploaded image is invalid");
  }

  referencedFileIndexes.push(fileIndex);

  // IMPORTANT: Wait for Cloudinary response
  const imageUrl = await uploadToCloudinary(
    uploadedImage.buffer
  );

  console.log("CLOUDINARY RETURNED URL:", imageUrl);
  console.log("URL TYPE:", typeof imageUrl);

  if (
    typeof imageUrl !== "string" ||
    !imageUrl.startsWith("https://res.cloudinary.com/")
  ) {
    throw new Error("Cloudinary returned an invalid image URL");
  }

  finalImages.push(imageUrl);

  continue;
}

      throw new Error("Unknown image type");
    }

    if (referencedFileIndexes.length !== uploadedFiles.length) {
      throw new Error(
        "Image upload data does not match image manifest"
      );
    }
// ==========================================
// VALIDATE FINAL IMAGE URLS
// ==========================================

const validImages = finalImages.filter(
  (url) =>
    typeof url === "string" &&
    url.trim() !== "" &&
    /^https?:\/\/.+/i.test(url.trim())
);

if (validImages.length !== finalImages.length) {
  throw new Error(
    "Invalid image URL detected. Product was not updated."
  );
}

if (validImages.length === 0) {
  throw new Error("At least one valid product image is required");
}

product.images = validImages;
    product.images = finalImages;

    console.log("UPDATED PRODUCT IMAGES:", product.images);
  } catch (error) {
    console.error("IMAGE UPDATE ERROR:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Invalid image update data",
    });
  }
}
    // ==========================================
    // SAVE
    // ==========================================

    await product.save();

    // ==========================================
    // FETCH UPDATED PRODUCT
    // ==========================================

    const updatedProduct = await Product.findById(product._id)
      .populate("category", "name slug")
      .populate(
        "seller",
        "name email phone companyName city state"
      );

    if (!updatedProduct) {
      return res.status(404).json({
        success: false,
        message: "Product was updated but could not be fetched",
      });
    }

    // ==========================================
    // RESPONSE
    // ==========================================

    const responseProduct = updatedProduct.toObject();

    responseProduct.customFields =
      responseProduct.customFields || [];

    responseProduct.specifications =
      responseProduct.specifications || [];

    responseProduct.images =
      responseProduct.images || [];

    return res.status(200).json({
      success: true,
      message: "Product updated successfully",
      data: responseProduct,
    });
  } catch (error) {
    console.error("\nUPDATE PRODUCT ERROR:");
    console.error("Name:", error.name);
    console.error("Message:", error.message);
    console.error(error);

    // MongoDB duplicate-key protection.
    if (error.code === 11000) {
      const duplicateField = Object.keys(
        error.keyPattern || {}
      )[0];

      const message =
        duplicateField === "normalizedName"
          ? "Product name already exists. Please use a unique product name."
          : duplicateField === "slug"
            ? "This product URL already exists."
            : "A duplicate value already exists.";

      return res.status(409).json({
        success: false,
        message,
      });
    }

    // Mongoose validation errors.
    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update product",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
};


// ==========================================
// DELETE PRODUCT
// ==========================================

export const deleteProduct =
  async (
    req,
    res
  ) => {

    try {

      const product =
        await Product.findById(
          req.params.id
        );

      if (!product) {

        return res.status(404).json({

          success: false,

          message:
            "Product not found",
        });
      }

      if (
        product.seller.toString() !==
        req.user._id.toString()
      ) {

        return res.status(403).json({

          success: false,

          message:
            "You can only delete your own products",
        });
      }

      await Product.findByIdAndDelete(
        product._id
      );

      return res.status(200).json({

        success: true,

        message:
          "Product deleted successfully",
      });

    } catch (error) {

      console.error(
        "Delete product error:",
        error
      );

      return res.status(500).json({

        success: false,

        message:
          "Failed to delete product",
      });
    }
  };

// ==========================================
// GET PRODUCTS BY CATEGORY SLUG
// ==========================================

export const getProductsByCategorySlug =
  async (
    req,
    res
  ) => {

    try {

      const {
        slug,
      } = req.params;

      const category =
        await Category.findOne({

          slug:
            slug.toLowerCase(),

          isActive:
            true,
        });

      if (!category) {

        return res.status(404).json({

          success: false,

          message:
            "Category not found",
        });
      }

      const products =
        await Product.find({

          category:
            category._id,

          status:
            "active",
        })
          .populate(
  "seller",
  "name email phone companyName city state"
)
          .populate(
            "category",
            "name slug"
          )
          .sort({
            createdAt: 1,
            _id: 1,
          });

      return res.status(200).json({

        success: true,

        count:
          products.length,

        data:
          products,
      });

    } catch (error) {

      console.error(
        "Get products by category slug error:",
        error
      );

      return res.status(500).json({

        success: false,

        message:
          "Failed to fetch category products",
      });
    }
  };
  // ==========================================
// BULK EXCEL PRODUCT UPLOAD
// ==========================================

const normalizeExcelHeader = (value) => {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
};

const parseExcelPairs = (value, fieldName) => {
  if (!value) return [];

  // JSON format is also supported
  if (typeof value === "string" && value.trim().startsWith("[")) {
    const parsed = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      throw new Error(`Invalid ${fieldName}`);
    }

    return fieldName === "Specifications"
      ? cleanSpecifications(parsed)
      : cleanCustomFields(parsed);
  }

  const entries = String(value)
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);

  return entries
    .map((entry) => {
      const separatorIndex = entry.indexOf("=");

      if (separatorIndex === -1) {
        throw new Error(
          `Invalid ${fieldName} format: ${entry}. Use Name=Value`
        );
      }

      const label = entry.slice(0, separatorIndex).trim();
      const val = entry.slice(separatorIndex + 1).trim();

      if (!label || !val) {
        throw new Error(`Invalid ${fieldName} entry: ${entry}`);
      }

      return fieldName === "Specifications"
        ? { label, value: val }
        : { name: label, value: val };
    });
};

const MAX_BULK_PRODUCTS = 500;
const MAX_BULK_IMAGES = 3;

// ==========================================
// XLSX EMBEDDED IMAGE HELPERS
// ==========================================
// Supports the common case where suppliers paste photos directly
// into Excel cells (instead of putting image URLs in columns).
// No extra dependency: .xlsx is a ZIP we can read with Node's zlib.

const MIME_BY_EXT = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
};

// Cap a single uncompressed ZIP entry so a crafted workbook cannot
// expand to an unbounded amount of memory.
const MAX_ZIP_ENTRY_BYTES = 16 * 1024 * 1024;

const readZipEntries = (buffer) => {
  const entries = new Map();

  // End of central directory record (EOCD)
  let eocd = -1;

  for (
    let i = buffer.length - 22;
    i >= Math.max(0, buffer.length - 65557);
    i -= 1
  ) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }

  if (eocd === -1) return entries;

  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);

  for (let i = 0; i < total; i += 1) {
    if (offset + 46 > buffer.length) break;
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

    const compression = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);

    const name = buffer
      .slice(offset + 46, offset + 46 + nameLength)
      .toString("utf8");

    entries.set(name, {
      compression,
      compressedSize,
      uncompressedSize,
      localOffset,
    });

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
};

const readZipEntry = (buffer, entry) => {
  const { localOffset } = entry;

  if (localOffset + 30 > buffer.length) return null;
  if (buffer.readUInt32LE(localOffset) !== 0x04034b50) {
    return null;
  }

  if (
    entry.uncompressedSize > MAX_ZIP_ENTRY_BYTES ||
    entry.compressedSize > MAX_ZIP_ENTRY_BYTES
  ) {
    return null;
  }

  const nameLength = buffer.readUInt16LE(localOffset + 26);
  const extraLength = buffer.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > buffer.length) return null;

  const data = buffer.slice(dataStart, dataEnd);

  if (entry.compression === 0) return data;

  if (entry.compression === 8) {
    return zlib.inflateRawSync(data, {
      maxOutputLength: MAX_ZIP_ENTRY_BYTES,
    });
  }

  return null;
};

const getZipText = (buffer, entries, name) => {
  const entry = entries.get(name);

  if (!entry) return null;

  const data = readZipEntry(buffer, entry);

  return data ? data.toString("utf8") : null;
};

const getZipBuffer = (buffer, entries, name) => {
  const entry = entries.get(name);

  if (!entry) return null;

  return readZipEntry(buffer, entry);
};

const normalizeZipPath = (base, target) => {
  if (!target) return "";

  const raw = target.replace(/\\/g, "/");

  if (raw.startsWith("/")) {
    return raw.replace(/^\/+/, "");
  }

  const baseParts = base.split("/");
  baseParts.pop(); // remove file name

  const parts = `${baseParts.join("/")}/${raw}`.split("/");
  const stack = [];

  for (const part of parts) {
    if (!part || part === ".") continue;

    if (part === "..") {
      stack.pop();
      continue;
    }

    stack.push(part);
  }

  return stack.join("/");
};

const parseXmlAttributes = (tag) => {
  const attrs = {};
  const re = /([A-Za-z_][\w:.-]*)="([^"]*)"/g;
  let match;

  while ((match = re.exec(tag)) !== null) {
    attrs[match[1]] = match[2];
  }

  return attrs;
};

// ==========================================
// "PLACE IN CELL" IMAGES (RICH VALUES)
// ==========================================
// Modern Excel stores images inserted "in cell" as rich values, not
// as drawing anchors. The chain is:
//   sheet cell @vm -> metadata.xml -> richData/richValue*.xml
//   -> richData/richValueRel.xml -> media/*
// Both the legacy (richValue*) and modern (rdrichvalue*) stores are
// supported.

const extractInCellImageMap = (
  buffer,
  entries,
  sheetXml
) => {
  const imagesByRow = new Map();

  const isBlank = (value) =>
    value === undefined ||
    value === null ||
    String(value).trim() === "";

  const getTags = (xml, tagName) => {
    const re = new RegExp(
      `<(?:[A-Za-z_][\\w.-]*:)?${tagName}\\b[^>]*>`,
      "g"
    );

    return xml.match(re) || [];
  };

  const getBlocks = (xml, tagName) => {
    const re = new RegExp(
      `<(?:[A-Za-z_][\\w.-]*:)?${tagName}\\b[^>]*>[\\s\\S]*?<\\/(?:[A-Za-z_][\\w.-]*:)?${tagName}>`,
      "g"
    );

    return xml.match(re) || [];
  };

  const metadataXml = getZipText(
    buffer,
    entries,
    "xl/metadata.xml"
  );
  const richValueRelXml = getZipText(
    buffer,
    entries,
    "xl/richData/richValueRel.xml"
  );

  if (!metadataXml || !richValueRelXml) {
    return imagesByRow;
  }

  // 1) Metadata type index that means XLRICHVALUE.
  let xlRichValueType = 0;

  getTags(metadataXml, "metadataType").forEach(
    (tag, index) => {
      const attrs = parseXmlAttributes(tag);

      if (
        String(attrs.name || "").toUpperCase() ===
        "XLRICHVALUE"
      ) {
        xlRichValueType = index + 1;
      }
    }
  );

  // 2) futureMetadata(XLRICHVALUE) -> rich value indexes.
  let futureValues = [];

  for (const block of getBlocks(
    metadataXml,
    "futureMetadata"
  )) {
    const attrs = parseXmlAttributes(
      getTags(block, "futureMetadata")[0] || ""
    );

    if (
      String(attrs.name || "").toUpperCase() !==
      "XLRICHVALUE"
    ) {
      continue;
    }

    futureValues = getBlocks(block, "bk").map((bk) => {
      const rvb = getTags(bk, "rvb")[0] || "";
      const match = rvb.match(/\bi="(\d+)"/);

      return match ? Number(match[1]) : null;
    });

    break;
  }

  // 3) valueMetadata: the vm index is 1-based.
  const valueMetadataBlock =
    getBlocks(metadataXml, "valueMetadata")[0];

  if (!valueMetadataBlock) return imagesByRow;

  const valueBks = getBlocks(valueMetadataBlock, "bk");

  // 4) Rich value store (modern rdrichvalue.xml or legacy
  // richValue.xml).
  const richValueXml =
    getZipText(
      buffer,
      entries,
      "xl/richData/rdrichvalue.xml"
    ) ||
    getZipText(
      buffer,
      entries,
      "xl/richData/richValue.xml"
    );

  if (!richValueXml) return imagesByRow;

  const richValues = getBlocks(richValueXml, "rv").map(
    (block) => {
      const attrs = parseXmlAttributes(
        getTags(block, "rv")[0] || ""
      );

      const values = [];

      const valueTags =
        block.match(
          /<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*\/>|<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?v>/g
        ) || [];

      for (const valueTag of valueTags) {
        const valueAttrs = parseXmlAttributes(
          getTags(valueTag, "v")[0] || ""
        );

        const value = valueTag
          .replace(/^<[^>]*>/, "")
          .replace(/<\/[^>]*>$/, "")
          .trim();

        values.push({
          value,
          kind: valueAttrs.kind || "",
        });
      }

      return {
        structure: attrs.s ?? attrs.type,
        modern: attrs.s !== undefined,
        values,
      };
    }
  );

  // 5) Structures tell us which positional value is the image
  // relationship.
  const modernStructureXml = getZipText(
    buffer,
    entries,
    "xl/richData/rdrichvaluestructure.xml"
  );
  const legacyStructureXml = getZipText(
    buffer,
    entries,
    "xl/richData/richValueStructure.xml"
  );

  const modernStructures = modernStructureXml
    ? getBlocks(modernStructureXml, "s").map((block) => {
        const attrs = parseXmlAttributes(
          getTags(block, "s")[0] || ""
        );

        if (attrs.t !== "_localImage") return null;

        const keys = getTags(block, "k").map((tag) =>
          parseXmlAttributes(tag)
        );

        const position = keys.findIndex(
          (key) =>
            key.n === "_rvRel:LocalImageIdentifier"
        );

        return position >= 0 ? position : null;
      })
    : [];

  const legacyStructures = legacyStructureXml
    ? getBlocks(legacyStructureXml, "structure").map(
        (block) => {
          const members = getTags(block, "member").map(
            (tag) => parseXmlAttributes(tag)
          );

          const position = members.findIndex(
            (member) =>
              member.kind === "rel" ||
              member.name === "imageRel"
          );

          return position >= 0 ? position : null;
        }
      )
    : [];

  // 6) Relationship slot table.
  const relIds = [];

  for (const tag of getTags(
    richValueRelXml,
    "rel"
  )) {
    const attrs = parseXmlAttributes(tag);

    if (attrs["r:id"]) {
      relIds.push(attrs["r:id"]);
    }
  }

  if (!relIds.length) return imagesByRow;

  const richValueRelRelsXml = getZipText(
    buffer,
    entries,
    "xl/richData/_rels/richValueRel.xml.rels"
  );

  if (!richValueRelRelsXml) return imagesByRow;

  const relationshipTargets = new Map();

  for (const tag of richValueRelRelsXml.match(
    /<Relationship\b[^>]*\/?>/g
  ) || []) {
    const attrs = parseXmlAttributes(tag);

    if (attrs.Id && attrs.Target) {
      relationshipTargets.set(attrs.Id, attrs.Target);
    }
  }

  // 7) Worksheet cells with a vm pointer.
  for (const tag of getTags(sheetXml, "c")) {
    const attrs = parseXmlAttributes(tag);

    if (isBlank(attrs.vm)) continue;

    const ref = String(attrs.r || "");
    const rowMatch = ref.match(/^[A-Za-z]+(\d+)$/);

    if (!rowMatch) continue;

    const vm = Number(attrs.vm);

    if (!Number.isFinite(vm) || vm < 1) continue;

    const valueBk = valueBks[vm - 1];

    if (!valueBk) continue;

    const rc = parseXmlAttributes(
      getTags(valueBk, "rc")[0] || ""
    );
    const rcType = Number(rc.t);

    if (
      xlRichValueType &&
      rcType &&
      rcType !== xlRichValueType
    ) {
      continue;
    }

    const futureIndex = Number(rc.v);

    if (!Number.isFinite(futureIndex)) continue;

    const rvIndex = Number.isFinite(
      futureValues[futureIndex]
    )
      ? futureValues[futureIndex]
      : futureIndex;

    const richValue = richValues[rvIndex];

    if (!richValue) continue;

    const structureIndex = Number(richValue.structure);
    let keyPosition = null;

    if (Number.isFinite(structureIndex)) {
      keyPosition = richValue.modern
        ? modernStructures[structureIndex]
        : legacyStructures[structureIndex];
    }

    if (keyPosition === null || keyPosition === undefined) {
      keyPosition = richValue.values.findIndex(
        (item) => item.kind === "rel"
      );
    }

    if (keyPosition < 0 || keyPosition === undefined) {
      keyPosition = 0;
    }

    const relSlot = Number(
      richValue.values[keyPosition]?.value
    );

    if (!Number.isFinite(relSlot) || relSlot < 0) {
      continue;
    }

    const relId = relIds[relSlot];
    const target = relId
      ? relationshipTargets.get(relId)
      : null;

    if (!target) continue;

    const mediaPath = normalizeZipPath(
      "xl/richData/richValueRel.xml",
      target
    );

    if (!entries.get(mediaPath)) continue;

    const ext =
      mediaPath.split(".").pop()?.toLowerCase() || "jpg";
    const mimeType = MIME_BY_EXT[ext] || "image/jpeg";

    const row = Number(rowMatch[1]);
    const colLetters = ref.match(/^[A-Za-z]+/)?.[0] || "";

    let col = 0;

    for (const ch of colLetters.toUpperCase()) {
      col = col * 26 + (ch.charCodeAt(0) - 64);
    }

    col -= 1;

    const existing = imagesByRow.get(row) || [];

    if (existing.length >= MAX_BULK_IMAGES) continue;

    if (
      existing.some((image) => image.mediaPath === mediaPath)
    ) {
      continue;
    }

    existing.push({
      row,
      col,
      mediaPath,
      mimeType,
      ext,
    });

    imagesByRow.set(row, existing);
  }

  return imagesByRow;
};

const extractEmbeddedImagesFromXlsx = (
  buffer,
  sheetName
) => {
  const imagesByRow = new Map();

  try {
    const entries = readZipEntries(buffer);

    if (!entries.size) return imagesByRow;

    const workbookXml = getZipText(
      buffer,
      entries,
      "xl/workbook.xml"
    );
    const workbookRelsXml = getZipText(
      buffer,
      entries,
      "xl/_rels/workbook.xml.rels"
    );

    if (!workbookXml || !workbookRelsXml) {
      return imagesByRow;
    }

    const sheetTags =
      workbookXml.match(/<sheet\b[^>]*\/?>/g) || [];
    const relTags =
      workbookRelsXml.match(
        /<Relationship\b[^>]*\/?>/g
      ) || [];

    const relsById = new Map();

    for (const tag of relTags) {
      const attrs = parseXmlAttributes(tag);

      if (attrs.Id && attrs.Target) {
        relsById.set(attrs.Id, {
          target: attrs.Target,
          type: attrs.Type || "",
        });
      }
    }

    let sheetRelId = null;

    for (const tag of sheetTags) {
      const attrs = parseXmlAttributes(tag);
      const name = attrs.name || attrs["name"];
      const relId =
        attrs["r:id"] ||
        attrs["r:Id"] ||
        attrs["r:id".toLowerCase()];

      if (!relId) continue;

      if (!sheetName || name === sheetName) {
        sheetRelId = relId;
        if (name === sheetName) break;
      }
    }

    const sheetRel = sheetRelId
      ? relsById.get(sheetRelId)
      : null;

    if (!sheetRel?.target) return imagesByRow;

    const sheetPath = normalizeZipPath(
      "xl/workbook.xml",
      sheetRel.target
    );

    const sheetXml = getZipText(buffer, entries, sheetPath);

    if (!sheetXml) return imagesByRow;

    // Excel's "Place in Cell" images are not stored as drawing
    // anchors. Pull them from the rich value tables first so they
    // survive any early return in the floating-image path below.
    try {
      const inCellByRow = extractInCellImageMap(
        buffer,
        entries,
        sheetXml
      );

      for (const [row, images] of inCellByRow.entries()) {
        const existing = imagesByRow.get(row) || [];

        for (const image of images) {
          if (existing.length >= MAX_BULK_IMAGES) break;

          if (
            existing.some(
              (item) => item.mediaPath === image.mediaPath
            )
          ) {
            continue;
          }

          existing.push(image);
        }

        if (existing.length) {
          imagesByRow.set(row, existing);
        }
      }
    } catch (inCellError) {
      console.error(
        "IN-CELL XLSX IMAGE PARSE ERROR:",
        inCellError
      );
    }

    // Find drawing relationship for this sheet.
    const sheetDir = sheetPath.slice(
      0,
      sheetPath.lastIndexOf("/") + 1
    );
    const sheetFile = sheetPath.slice(
      sheetPath.lastIndexOf("/") + 1
    );
    const sheetRelsPath = `${sheetDir}_rels/${sheetFile}.rels`;
    const sheetRelsXml = getZipText(
      buffer,
      entries,
      sheetRelsPath
    );

    if (!sheetRelsXml) return imagesByRow;

    const sheetRelTags =
      sheetRelsXml.match(
        /<Relationship\b[^>]*\/?>/g
      ) || [];

    let drawingTarget = null;

    for (const tag of sheetRelTags) {
      const attrs = parseXmlAttributes(tag);
      const type = attrs.Type || "";

      if (type.includes("/drawing")) {
        drawingTarget = attrs.Target || null;
        break;
      }
    }

    if (!drawingTarget) return imagesByRow;

    const drawingPath = normalizeZipPath(
      sheetPath,
      drawingTarget
    );
    const drawingXml = getZipText(
      buffer,
      entries,
      drawingPath
    );

    if (!drawingXml) return imagesByRow;

    const drawingDir = drawingPath.slice(
      0,
      drawingPath.lastIndexOf("/") + 1
    );
    const drawingFile = drawingPath.slice(
      drawingPath.lastIndexOf("/") + 1
    );
    const drawingRelsPath = `${drawingDir}_rels/${drawingFile}.rels`;
    const drawingRelsXml = getZipText(
      buffer,
      entries,
      drawingRelsPath
    );

    const drawingRelTags =
      (drawingRelsXml || "").match(
        /<Relationship\b[^>]*\/?>/g
      ) || [];

    const drawingRels = new Map();

    for (const tag of drawingRelTags) {
      const attrs = parseXmlAttributes(tag);

      if (attrs.Id && attrs.Target) {
        drawingRels.set(attrs.Id, attrs.Target);
      }
    }

    const anchorRe =
      /<(?:xdr:)?(?:oneCellAnchor|twoCellAnchor)\b[\s\S]*?<\/(?:xdr:)?(?:oneCellAnchor|twoCellAnchor)>/g;

    let anchorMatch;

    while ((anchorMatch = anchorRe.exec(drawingXml)) !== null) {
      const anchorXml = anchorMatch[0];

      // Use the "from" cell (top-left) as the image's row.
      const fromMatch = anchorXml.match(
        /<(?:xdr:)?from>([\s\S]*?)<\/(?:xdr:)?from>/
      );

      const fromXml = fromMatch ? fromMatch[1] : anchorXml;

      const rowMatch = fromXml.match(
        /<(?:xdr:)?row>(\d+)<\/(?:xdr:)?row>/
      );
      const colMatch = fromXml.match(
        /<(?:xdr:)?col>(\d+)<\/(?:xdr:)?col>/
      );

      const blipMatch = anchorXml.match(
        /<(?:a:)?blip\b[^>]*\br:embed="([^"]+)"/
      );

      if (!rowMatch || !blipMatch) continue;

      // Drawing anchors are 0-based; sheet rows used by the
      // importer are 1-based (row 1 = header).
      const excelRow = Number(rowMatch[1]) + 1;
      const col = colMatch ? Number(colMatch[1]) : 0;
      const embedId = blipMatch[1];
      const target = drawingRels.get(embedId);

      if (!target) continue;

      if (excelRow < 2) continue;

      const mediaPath = normalizeZipPath(drawingPath, target);
      const mediaEntry = entries.get(mediaPath);

      if (!mediaEntry) continue;

      const ext = mediaPath
        .split(".")
        .pop()
        ?.toLowerCase() || "jpg";
      const mimeType = MIME_BY_EXT[ext] || "image/jpeg";

      const existing = imagesByRow.get(excelRow) || [];

      if (existing.length >= MAX_BULK_IMAGES) continue;

      // Avoid duplicates by media path within the same row.
      if (existing.some((img) => img.mediaPath === mediaPath)) {
        continue;
      }

      existing.push({
        row: excelRow,
        col,
        mediaPath,
        mimeType,
        ext,
      });

      imagesByRow.set(excelRow, existing);
    }
  } catch (error) {
    console.error(
      "EMBEDDED XLSX IMAGE PARSE ERROR:",
      error
    );
  }

  return imagesByRow;
};

const MAX_EMBEDDED_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_EMBEDDED_TOTAL_BYTES = 200 * 1024 * 1024;

const extractEmbeddedImageBuffers = (
  buffer,
  embeddedByRow
) => {
  const result = new Map();

  try {
    const entries = readZipEntries(buffer);
    let totalBytes = 0;

    for (const [row, images] of embeddedByRow.entries()) {
      if (totalBytes >= MAX_EMBEDDED_TOTAL_BYTES) break;

      const buffers = [];
      const ordered = [...images].sort(
        (a, b) => a.col - b.col
      );

      for (const image of ordered) {
        const data = getZipBuffer(
          buffer,
          entries,
          image.mediaPath
        );

        if (!data || !data.length) continue;
        if (data.length > MAX_EMBEDDED_IMAGE_BYTES) continue;

        totalBytes += data.length;

        buffers.push({
          buffer: data,
          mimeType: image.mimeType,
          originalName:
            image.mediaPath.split("/").pop() ||
            `image.${image.ext}`,
        });

        if (
          buffers.length >= MAX_BULK_IMAGES ||
          totalBytes >= MAX_EMBEDDED_TOTAL_BYTES
        ) {
          break;
        }
      }

      if (buffers.length) {
        result.set(row, buffers);
      }
    }
  } catch (error) {
    console.error(
      "EMBEDDED XLSX IMAGE BUFFER ERROR:",
      error
    );
  }

  return result;
};

// In-memory store for embedded image buffers while a bulk job is
// queued/processing. Safe because the bulk queue is in-process.
const bulkJobEmbeddedImages = new Map();

const uploadEmbeddedImagesToCloudinary = async (
  images
) => {
  const uploaded = [];
  const skippedImages = [];

  const settled = await Promise.allSettled(
    images.map(async (image) => {
      const url = await uploadToCloudinary(image.buffer);

      if (!isProductImageUrl(url)) {
        throw new Error("Cloudinary returned an invalid image URL");
      }

      return url;
    })
  );

  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      uploaded.push(outcome.value);
    } else {
      skippedImages.push({
        url: images[index]?.originalName || "embedded-image",
        reason:
          outcome.reason?.message || "Image upload failed",
      });
    }
  });

  return { uploaded, skippedImages };
};

// ==========================================
// BULK IMAGE HELPERS
// ==========================================

// Collect image URLs from both the combined "Images" column
// (comma / semicolon / newline separated) and the separate
// "Image 1" ... "Image 3" columns. Deduped and capped.
const collectImageUrls = (getValue) => {
  const parts = [
    getValue("Images"),
    getValue("Image 1"),
    getValue("Image 2"),
    getValue("Image 3"),
  ]
    .filter(Boolean)
    .flatMap((value) => String(value).split(/[,;\n\r]+/))
    .map((url) => url.trim())
    .filter((url) => /^https?:\/\//i.test(url));

  const unique = [];
  const seen = new Set();

  for (const url of parts) {
    if (seen.has(url)) continue;

    seen.add(url);
    unique.push(url);

    if (unique.length >= MAX_BULK_IMAGES) break;
  }

  return unique;
};

// Re-upload remote image URLs to our Cloudinary. Individual
// failures are non-fatal: returns the successes + skipped list.
const uploadImageUrlsToCloudinary = async (urls) => {
  const uploaded = [];
  const skippedImages = [];

  const settled = await Promise.allSettled(
    urls.map(async (url) => {
      const result = await cloudinary.uploader.upload(url, {
        folder: "advixio/products",
        resource_type: "image",
      });

      if (!result?.secure_url) {
        throw new Error("Cloudinary image upload failed");
      }

      return result.secure_url;
    })
  );

  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      uploaded.push(outcome.value);
    } else {
      skippedImages.push({
        url: urls[index],
        reason:
          outcome.reason?.message || "Image upload failed",
      });
    }
  });

  return { uploaded, skippedImages };
};

// ==========================================
// BULK ERROR REPORT
// ==========================================

const buildErrorReportBase64 = (results) => {
  const issueRows = results
    .filter(
      (result) =>
        result.status !== "created" ||
        (Array.isArray(result.skippedImages) &&
          result.skippedImages.length > 0)
    )
    .map((result) => ({
      Row: result.row,
      "Product Name": result.name || "",
      Status: result.status,
      Message: result.message || "",
      "Skipped Images": (result.skippedImages || [])
        .map((image) => image.url)
        .join(", "),
    }));

  if (!issueRows.length) {
    return null;
  }

  const worksheet =
    XLSX.utils.json_to_sheet(issueRows);
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    "Errors"
  );

  return XLSX.write(workbook, {
    type: "base64",
    bookType: "xlsx",
  });
};

// ==========================================
// BULK UPLOAD QUEUE (one job at a time)
// ==========================================

const bulkJobQueue = [];
let activeBulkJobId = null;

const drainBulkUploadQueue = () => {
  if (activeBulkJobId) return;

  const nextJobId = bulkJobQueue.shift();

  if (!nextJobId) return;

  activeBulkJobId = nextJobId;

  processBulkUploadJob(nextJobId)
    .catch((error) => {
      console.error("BULK JOB PROCESS ERROR:", error);
    })
    .finally(() => {
      activeBulkJobId = null;
      drainBulkUploadQueue();
    });
};

const scheduleBulkUploadJob = (jobId) => {
  bulkJobQueue.push(String(jobId));
  drainBulkUploadQueue();
};

// ==========================================
// PROCESS A SINGLE EXCEL ROW
// ==========================================

const processBulkUploadRow = async ({
  getValue,
  excelRowNumber,
  uploadedNames,
  seller,
  embeddedImages = [],
}) => {
  const name = getValue("Product Name", "Name");
  const category = getValue("Category");

  if (!name) {
    throw new Error("Product Name is required");
  }

  if (!category) {
    throw new Error("Category is required");
  }

  const cleanName = name.replace(/\s+/g, " ");
  const normalizedName = cleanName.toLowerCase();

  // Duplicate within the same Excel file
  if (uploadedNames.has(normalizedName)) {
    return {
      row: excelRowNumber,
      name: cleanName,
      status: "skipped",
      message: "Duplicate product name in Excel file",
    };
  }

  // Duplicate in existing database
  const existingProduct = await Product.findOne({
    normalizedName,
  }).select("_id");

  if (existingProduct) {
    uploadedNames.add(normalizedName);

    return {
      row: excelRowNumber,
      name: cleanName,
      status: "skipped",
      message: "Product name already exists",
    };
  }

  const categoryExists = await resolveCategory(category);

  if (!categoryExists) {
    throw new Error("Invalid category");
  }

  // Price
  const priceValue = getValue("Price");
  let parsedPrice;

  if (priceValue !== "") {
    parsedPrice = Number(priceValue);

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      throw new Error("Invalid price");
    }
  }

  // Specifications
  const specifications = parseExcelPairs(
    getValue("Specifications"),
    "Specifications"
  );

  // Custom Fields
  const customFields = parseExcelPairs(
    getValue("Custom Fields"),
    "Custom Fields"
  );

  // Slug
  const baseSlug = createSlug(cleanName);

  if (!baseSlug) {
    throw new Error("Unable to generate product URL");
  }

  let slug = baseSlug;
  let slugAttempt = 0;

  while (await Product.exists({ slug })) {
    slugAttempt++;
    slug = `${baseSlug}-${Date.now()}-${slugAttempt}`;
  }

  // Images: photos pasted into Excel cells take priority, then
  // image URLs in the sheet fill any remaining slots.
  const imageUrls = collectImageUrls(getValue);
  let uploadedImages = [];
  let skippedImages = [];

  if (embeddedImages.length) {
    const embeddedResult =
      await uploadEmbeddedImagesToCloudinary(
        embeddedImages.slice(0, MAX_BULK_IMAGES)
      );

    uploadedImages = embeddedResult.uploaded;
    skippedImages = embeddedResult.skippedImages;
  }

  const remainingSlots = Math.max(
    0,
    MAX_BULK_IMAGES - uploadedImages.length
  );

  if (imageUrls.length && remainingSlots > 0) {
    const imageResult =
      await uploadImageUrlsToCloudinary(
        imageUrls.slice(0, remainingSlots)
      );

    uploadedImages = [
      ...uploadedImages,
      ...imageResult.uploaded,
    ].slice(0, MAX_BULK_IMAGES);

    skippedImages = [
      ...skippedImages,
      ...imageResult.skippedImages,
    ];
  } else if (imageUrls.length && remainingSlots <= 0) {
    skippedImages.push(
      ...imageUrls.map((url) => ({
        url,
        reason:
          "Maximum 3 images per product (embedded photos used)",
      }))
    );
  }

  const productData = {
    name: cleanName,
    normalizedName,
    slug,

    shortDescription: getValue("Short Description"),
    description: getValue("Description"),

    category: categoryExists._id,

    subcategory: getValue("Subcategory"),
    brand: getValue("Brand"),
    model: getValue("Model"),

    price: parsedPrice,

    unit: getValue("Unit") || "Piece",

    images: uploadedImages,

    specifications,
    customFields,

    seller: seller._id,

    companyName: seller.companyName || "",

    location: {
      city: seller.city || "",
      state: seller.state || "",
      country: "India",
    },
  };

  const product = await Product.create(productData);

  uploadedNames.add(normalizedName);

  return {
    row: excelRowNumber,
    name: cleanName,
    status: "created",
    productId: product._id,
    imageCount: uploadedImages.length,
    skippedImages: skippedImages.length
      ? skippedImages
      : undefined,
  };
};

// ==========================================
// BACKGROUND WORKER
// ==========================================

async function processBulkUploadJob(jobId) {
  try {
    await runBulkUploadJob(jobId);
  } finally {
    // Embedded photo buffers are only needed while the job runs.
    bulkJobEmbeddedImages.delete(String(jobId));
  }
}

async function runBulkUploadJob(jobId) {
  const job = await BulkUploadJob.findById(jobId);

  if (!job) return;

  if (
    job.status === "completed" ||
    job.status === "failed"
  ) {
    return;
  }

  try {
    const seller = await User.findById(job.user);

    if (!seller) {
      job.status = "failed";
      job.errorMessage = "Seller account not found";
      job.completedAt = new Date();
      await job.save();
      return;
    }

    job.status = "processing";
    job.startedAt = job.startedAt || new Date();
    job.errorMessage = "";
    await job.save();

    const results = Array.isArray(job.results)
      ? job.results
      : [];

    const processedRows = new Set(
      results.map((result) => result.row)
    );

    const uploadedNames = new Set(
      results
        .filter(
          (result) =>
            result.status === "created" && result.name
        )
        .map((result) =>
          String(result.name).toLowerCase()
        )
    );

    let created = job.created || 0;
    let skipped = job.skipped || 0;
    let failed = job.failed || 0;
    let processed = job.processed || 0;

    const rows = Array.isArray(job.rows)
      ? job.rows
      : [];

    const embeddedByRow =
      bulkJobEmbeddedImages.get(String(job._id)) ||
      new Map();

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index] || {};
      const storedRow = Number(row.__excelRow);
      const excelRowNumber =
        Number.isFinite(storedRow) && storedRow > 0
          ? storedRow
          : index + 2;

      if (processedRows.has(excelRowNumber)) {
        continue;
      }

      const getValue = (...keys) => {
        for (const key of keys) {
          const value =
            row[normalizeExcelHeader(key)];

          if (value !== undefined && value !== null) {
            return String(value).trim();
          }
        }

        return "";
      };

      let result;

      try {
        result = await processBulkUploadRow({
          getValue,
          excelRowNumber,
          uploadedNames,
          seller,
          embeddedImages:
            embeddedByRow.get(excelRowNumber) || [],
        });
      } catch (error) {
        result = {
          row: excelRowNumber,
          name: getValue("Product Name", "Name"),
          status: "failed",
          message:
            error.code === 11000
              ? "Duplicate product name or URL"
              : error.message ||
                "Failed to create product",
        };
      }

      processed++;

      if (result.status === "created") {
        created++;
      } else if (result.status === "skipped") {
        skipped++;
      } else {
        failed++;
      }

      results.push(result);

      if (
        processed % 10 === 0 ||
        processed === rows.length
      ) {
        job.results = results;
        job.processed = processed;
        job.created = created;
        job.skipped = skipped;
        job.failed = failed;
        job.markModified("results");
        await job.save();
      }
    }

    job.results = results;
    job.processed = processed;
    job.created = created;
    job.skipped = skipped;
    job.failed = failed;
    job.status = "completed";
    job.completedAt = new Date();
    job.markModified("results");

    const errorReportBase64 =
      buildErrorReportBase64(results);

    if (errorReportBase64) {
      job.errorReportBase64 = errorReportBase64;
      job.errorReportFilename =
        "bulk-upload-report.xlsx";
    }

    await job.save();
  } catch (error) {
    console.error("BULK JOB FATAL ERROR:", error);

    job.status = "failed";
    job.errorMessage =
      error.message || "Failed to process bulk upload";
    job.completedAt = new Date();
    await job.save();

    throw error;
  }
}

// ==========================================
// RECOVER JOBS ON STARTUP
// ==========================================

export const recoverBulkUploadJobs = async () => {
  try {
    await BulkUploadJob.updateMany(
      { status: { $in: ["queued", "processing"] } },
      { $set: { status: "queued" } }
    );

    const jobs = await BulkUploadJob.find({
      status: "queued",
    }).select("_id");

    jobs.forEach((job) => scheduleBulkUploadJob(job._id));

    if (jobs.length) {
      console.log(
        `♻️  Requeued ${jobs.length} bulk upload job(s)`
      );
    }
  } catch (error) {
    console.error("BULK JOB RECOVERY ERROR:", error);
  }
};

// ==========================================
// START BULK UPLOAD (async)
// ==========================================

export const bulkUploadProducts = async (req, res) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file",
      });
    }

    let excelBuffer = req.file.buffer;

    // Browser uploads may be gzip-compressed to save bandwidth.
    if (
      Buffer.isBuffer(excelBuffer) &&
      excelBuffer.length > 2 &&
      excelBuffer[0] === 0x1f &&
      excelBuffer[1] === 0x8b
    ) {
      try {
        excelBuffer = await gunzipBuffer(excelBuffer, {
          maxOutputLength: 150 * 1024 * 1024,
        });
      } catch (decompressError) {
        return res.status(400).json({
          success: false,
          message:
            "Could not read the uploaded Excel file. Please try exporting it again.",
        });
      }
    }

    const workbook = XLSX.read(excelBuffer, {
      type: "buffer",
    });

    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
      return res.status(400).json({
        success: false,
        message: "Excel sheet is empty",
      });
    }

    const worksheet = workbook.Sheets[sheetName];

    const rawRows = XLSX.utils.sheet_to_json(worksheet, {
      defval: "",
      raw: false,
      // Keep blank rows so sheet row numbers stay aligned with
      // embedded image anchors.
      blankrows: true,
    });

    const rows = rawRows
      .map((row, index) => ({
        row,
        excelRow: index + 2,
      }))
      .filter(({ row }) =>
        Object.values(row).some(
          (value) => String(value).trim() !== ""
        )
      )
      .map(({ row, excelRow }) => {
        const normalized = {};

        Object.entries(row).forEach(([key, value]) => {
          normalized[normalizeExcelHeader(key)] = value;
        });

        normalized.__excelRow = excelRow;

        return normalized;
      });

    if (!rows.length) {
      return res.status(400).json({
        success: false,
        message: "No product data found in Excel",
      });
    }

    if (rows.length > MAX_BULK_PRODUCTS) {
      return res.status(400).json({
        success: false,
        message: `Maximum ${MAX_BULK_PRODUCTS} products can be uploaded at once`,
      });
    }

    const job = await BulkUploadJob.create({
      user: req.user._id,
      originalFilename: req.file.originalname || "",
      status: "queued",
      rows,
      total: rows.length,
    });

    // Photos pasted into Excel cells are not part of the sheet
    // data, so pull them out of the .xlsx archive and hold them in
    // memory until this job runs (the queue is in-process).
    try {
      const embeddedByRow = extractEmbeddedImagesFromXlsx(
        excelBuffer,
        sheetName
      );

      if (embeddedByRow.size) {
        const embeddedBuffers =
          extractEmbeddedImageBuffers(
            excelBuffer,
            embeddedByRow
          );

        if (embeddedBuffers.size) {
          bulkJobEmbeddedImages.set(
            String(job._id),
            embeddedBuffers
          );

          console.log(
            `EMBEDDED XLSX IMAGES: ${embeddedBuffers.size} row(s) queued for job ${job._id}`
          );
        }
      }
    } catch (embedError) {
      // Embedded photos are optional; URL columns still work.
      console.error(
        "EMBEDDED IMAGE EXTRACTION FAILED:",
        embedError
      );
    }

    scheduleBulkUploadJob(job._id);

    return res.status(202).json({
      success: true,
      message: "Bulk product upload queued",
      jobId: job._id,
      status: "queued",
      total: job.total,
    });
  } catch (error) {
    console.error("BULK PRODUCT UPLOAD ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to process Excel file",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
};

// ==========================================
// GET BULK UPLOAD STATUS
// ==========================================

export const getBulkUploadStatus = async (req, res) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { jobId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(jobId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid job id",
      });
    }

    const job = await BulkUploadJob.findById(jobId);

    if (!job) {
      return res.status(404).json({
        success: false,
        message: "Bulk upload job not found",
      });
    }

    const isOwner =
      String(job.user) === String(req.user._id);
    const isAdmin = req.user?.role === "admin";

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message:
          "Not authorized to view this bulk upload job",
      });
    }

    const payload = {
      success: true,
      jobId: job._id,
      status: job.status,
      progress: {
        total: job.total,
        processed: job.processed,
        created: job.created,
        skipped: job.skipped,
        failed: job.failed,
      },
      startedAt: job.startedAt,
      completedAt: job.completedAt,
    };

    if (job.status === "completed") {
      payload.results = job.results;

      if (job.errorReportBase64) {
        payload.errorReport = {
          filename:
            job.errorReportFilename ||
            "bulk-upload-report.xlsx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          base64: job.errorReportBase64,
        };
      }
    }

    if (
      job.status === "failed" ||
      job.errorMessage
    ) {
      payload.errorMessage = job.errorMessage;
    }

    return res.status(200).json(payload);
  } catch (error) {
    console.error("BULK STATUS ERROR:", error);

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch bulk upload status",
    });
  }
};

// ==========================================
// BULK PRODUCT IMAGES
// ==========================================
// Two-step flow used by the supplier dashboard:
// 1. /bulk-images/upload receives compressed image files and
//    returns their Cloudinary URLs (path order preserved).
// 2. /bulk-images/assign attaches those URLs to products owned
//    by the authenticated supplier.

const CLOUDINARY_CLOUD_NAME =
  process.env.CLOUDINARY_CLOUD_NAME || "";

const isProductImageUrl = (value) => {
  if (typeof value !== "string") return false;

  const url = value.trim();

  if (
    !/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/.+/i.test(
      url
    )
  ) {
    return false;
  }

  return CLOUDINARY_CLOUD_NAME
    ? url.startsWith(
        `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/`
      )
    : true;
};

export const uploadBulkImages = async (req, res) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const files = Array.isArray(req.files) ? req.files : [];

    if (!files.length) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one image",
      });
    }

    if (files.length > 10) {
      return res.status(400).json({
        success: false,
        message: "Maximum 10 images per request",
      });
    }

    const results = await Promise.all(
      files.map(async (file, index) => {
        try {
          if (
            !Buffer.isBuffer(file.buffer) ||
            !file.mimetype?.startsWith("image/")
          ) {
            throw new Error("Invalid image file");
          }

          const url = await uploadToCloudinary(file.buffer);

          if (!isProductImageUrl(url)) {
            throw new Error(
              "Cloudinary returned an invalid image URL"
            );
          }

          return {
            index,
            originalName: file.originalname || "",
            url,
          };
        } catch (error) {
          return {
            index,
            originalName: file.originalname || "",
            error: error.message || "Image upload failed",
          };
        }
      })
    );

    const uploaded = results.filter(
      (result) => result.url
    ).length;

    return res.status(200).json({
      success: uploaded > 0,
      uploaded,
      failed: results.length - uploaded,
      results,
    });
  } catch (error) {
    console.error("BULK IMAGE UPLOAD ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to upload images",
    });
  }
};

export const assignBulkImages = async (req, res) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const assignments = Array.isArray(req.body?.assignments)
      ? req.body.assignments
      : [];

    if (!assignments.length) {
      return res.status(400).json({
        success: false,
        message: "No image assignments were provided",
      });
    }

    if (assignments.length > 200) {
      return res.status(400).json({
        success: false,
        message: "Maximum 200 products per request",
      });
    }

    const normalized = assignments.map((assignment) => ({
      productId: String(assignment?.productId || ""),
      incoming: Array.isArray(assignment?.images)
        ? assignment.images
        : [],
    }));

    const validIds = normalized
      .map((item) => item.productId)
      .filter((id) => mongoose.Types.ObjectId.isValid(id));

    // Fetch every product in one query instead of one findOne
    // per assignment.
    const products = validIds.length
      ? await Product.find({
          _id: { $in: validIds },
          seller: req.user._id,
        })
          .select("images")
          .lean()
      : [];

    const productMap = new Map(
      products.map((product) => [
        String(product._id),
        product,
      ])
    );

    const seenProductIds = new Set();
    const bulkOperations = [];

    const results = normalized.map(
      ({ productId, incoming }) => {
        const fail = (message) => ({
          productId,
          success: false,
          added: 0,
          skipped: 0,
          message,
        });

        if (!mongoose.Types.ObjectId.isValid(productId)) {
          return fail("Invalid product id");
        }

        if (seenProductIds.has(productId)) {
          return fail("Duplicate product id");
        }

        seenProductIds.add(productId);

        const product = productMap.get(productId);

        if (!product) {
          return fail("Product not found");
        }

        const urls = [];
        const seen = new Set();

        for (const value of incoming) {
          if (typeof value !== "string") continue;

          const url = value.trim();

          if (
            !isProductImageUrl(url) ||
            seen.has(url)
          ) {
            continue;
          }

          seen.add(url);
          urls.push(url);
        }

        if (!urls.length) {
          return fail("No valid image URLs");
        }

        const existing = Array.isArray(product.images)
          ? product.images
          : [];

        const merged = [...existing];
        let added = 0;
        let skipped = 0;

        for (const url of urls) {
          if (
            merged.length >= MAX_BULK_IMAGES ||
            merged.includes(url)
          ) {
            skipped += 1;
            continue;
          }

          merged.push(url);
          added += 1;
        }

        if (added > 0) {
          bulkOperations.push({
            updateOne: {
              filter: {
                _id: product._id,
                seller: req.user._id,
              },
              update: { $set: { images: merged } },
            },
          });
        }

        return {
          productId,
          success: true,
          added,
          skipped,
          images: merged,
        };
      }
    );

    if (bulkOperations.length > 0) {
      await Product.bulkWrite(bulkOperations, {
        ordered: false,
      });
    }

    const updated = results.filter(
      (result) => result.success
    ).length;

    return res.status(200).json({
      success: updated > 0,
      updated,
      failed: results.length - updated,
      results,
    });
  } catch (error) {
    console.error("BULK IMAGE ASSIGN ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to attach images",
    });
  }
};

// ==========================================
// DOWNLOAD BULK UPLOAD TEMPLATE
// ==========================================

export const downloadBulkUploadTemplate = async (
  req,
  res
) => {
  try {
    const headers = [
      "Product Name",
      "Category",
      "Short Description",
      "Description",
      "Price",
      "Unit",
      "Subcategory",
      "Brand",
      "Model",
      "Specifications",
      "Custom Fields",
      "Images",
      "Image 1",
      "Image 2",
      "Image 3",
    ];

    const example = {
      "Product Name": "Industrial Bearing 6204",
      Category: "Industrial Machinery",
      "Short Description":
        "High-quality sealed ball bearing",
      Description:
        "Durable 6204 sealed ball bearing for industrial use.",
      Price: 199.5,
      Unit: "Piece",
      Subcategory: "Bearings",
      Brand: "SKF",
      Model: "6204-2RS",
      Specifications:
        "Material=Chrome Steel;Inner Diameter=20mm;Outer Diameter=47mm",
      "Custom Fields":
        "Warranty=1 Year;Origin=India",
      Images:
        "https://example.com/image-1.jpg, https://example.com/image-2.jpg",
      "Image 1": "https://example.com/image-1.jpg",
      "Image 2": "https://example.com/image-2.jpg",
      "Image 3": "",
    };

    const worksheet = XLSX.utils.json_to_sheet(
      [example],
      { header: headers }
    );
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      "Products"
    );

    const buffer = XLSX.write(workbook, {
      type: "buffer",
      bookType: "xlsx",
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="bulk-product-upload-template.xlsx"'
    );

    return res.send(buffer);
  } catch (error) {
    console.error("BULK TEMPLATE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate template",
    });
  }
};