import mongoose from "mongoose";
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

console.log("========== UPDATE IMAGE DEBUG ==========");

console.log("FILES COUNT:", req.files?.length);

req.files?.forEach((file, index) => {
  console.log(`FILE ${index}:`, {
    originalname: file.originalname,
    mimetype: file.mimetype,
    path: file.path,
    hasBuffer: !!file.buffer,
    size: file.size,
    keys: Object.keys(file),
  });
});

console.log("IMAGE MANIFEST:", req.body.imageManifest);

console.log("========================================");



    if (uploadedFiles.length > 3) {
      return res.status(400).json({
        success: false,
        message: "You can upload maximum 3 images",
      });
    }

    const imageUrls = uploadedFiles
      .map((file) => file.path)
      .filter(Boolean);

    if (imageUrls.length !== uploadedFiles.length) {
      return res.status(400).json({
        success: false,
        message: "One or more uploaded images are invalid",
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
    .filter(Boolean);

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

  // Images
  const imageUrls = collectImageUrls(getValue);
  let uploadedImages = [];
  let skippedImages = [];

  if (imageUrls.length) {
    const imageResult =
      await uploadImageUrlsToCloudinary(imageUrls);

    uploadedImages = imageResult.uploaded;
    skippedImages = imageResult.skippedImages;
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
    skippedImages: skippedImages.length
      ? skippedImages
      : undefined,
  };
};

// ==========================================
// BACKGROUND WORKER
// ==========================================

async function processBulkUploadJob(jobId) {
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

    for (let index = 0; index < rows.length; index++) {
      const excelRowNumber = index + 2;

      if (processedRows.has(excelRowNumber)) {
        continue;
      }

      const row = rows[index] || {};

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

    const workbook = XLSX.read(req.file.buffer, {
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
    });

    const rows = rawRows
      .filter((row) =>
        Object.values(row).some(
          (value) => String(value).trim() !== ""
        )
      )
      .map((row) => {
        const normalized = {};

        Object.entries(row).forEach(([key, value]) => {
          normalized[normalizeExcelHeader(key)] = value;
        });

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