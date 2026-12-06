import mongoose from "mongoose";
import Category from "../models/Category.js";
import Product from "../models/Product.js";

// ==========================================
// COMMON HELPERS
// ==========================================

const slugify = (value = "") =>
  value
    .toString()
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const normalizeQuestion = (question = "") =>
  question
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const normalizeCategoryName = (name = "") =>
  name.toString().trim().replace(/\s+/g, " ").toLowerCase();

const isDuplicateName = async (name, excludeId = null) => {
  const normalized = normalizeCategoryName(name);
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const existing = await Category.findOne({
    name: { $regex: new RegExp(`^${escaped}$`, "i") },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  }).select("_id");

  return Boolean(existing);
};

// Check duplicate FAQ questions across all category pages
const checkDuplicateFAQs = async (
  faqs,
  excludeCategoryId = null
) => {
  const categories = await Category.find(
    excludeCategoryId
      ? { _id: { $ne: excludeCategoryId } }
      : {}
  ).select("faqs");

  const existingQuestions = new Set();

  categories.forEach((category) => {
    category.faqs?.forEach((faq) => {
      existingQuestions.add(normalizeQuestion(faq.question));
    });
  });

  const submittedQuestions = new Set();

  for (const faq of faqs || []) {
    const question = normalizeQuestion(faq.question || "");

    if (!question) {
      return "FAQ question is required.";
    }

    if (!faq.answer?.trim()) {
      return "FAQ answer is required.";
    }

    if (existingQuestions.has(question)) {
      return `This FAQ question already exists on another page: ${faq.question}`;
    }

    if (submittedQuestions.has(question)) {
      return `Duplicate FAQ question found: ${faq.question}`;
    }

    submittedQuestions.add(question);
  }

  return null;
};

// Validate parent category
const validateParentCategory = async (
  parentCategory,
  currentId = null
) => {
  if (!parentCategory) return null;

  if (!isValidId(parentCategory)) {
    return "Invalid parent category ID.";
  }

  if (
    currentId &&
    parentCategory.toString() === currentId.toString()
  ) {
    return "A category cannot be its own parent.";
  }

  const parent = await Category.findById(parentCategory);

  if (!parent) {
    return "Parent category not found.";
  }

  // Only two levels: Category -> Subcategory
  if (parent.parentCategory) {
    return "Subcategory cannot have another subcategory.";
  }

  return null;
};

// ==========================================
// 1. PUBLIC: GET ALL ACTIVE CATEGORIES
// ==========================================

export const getCategories = async (req, res) => {
  try {
    const categories = await Category.find({
      isActive: true,
    })
      .sort({
        sortOrder: 1,
        name: 1,
      })
      .lean();

    res.status(200).json({
      success: true,
      count: categories.length,
      data: categories,
    });
  } catch (error) {
    console.error("Get categories error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch categories",
    });
  }
};

// ==========================================
// 2. PUBLIC: GET CATEGORY BY SLUG
// ==========================================

export const getCategoryBySlug = async (req, res) => {
  try {
    const { slug } = req.params;

    const category = await Category.findOne({
      slug: slug.toLowerCase(),
      isActive: true,
    }).populate("parentCategory", "name slug");

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    const data = category.toObject();

    // Public page only exposes visible, complete FAQs in display order.
    data.faqs = (data.faqs || [])
      .filter(
        (faq) =>
          faq &&
          faq.isVisible !== false &&
          typeof faq.question === "string" &&
          faq.question.trim() &&
          typeof faq.answer === "string" &&
          faq.answer.replace(/<[^>]*>/g, "").trim()
      )
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Get category by slug error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch category",
    });
  }
};

// ==========================================
// 3. ADMIN: GET CATEGORY TREE + PRODUCT COUNT
// ==========================================

export const getAdminCategories = async (req, res) => {
  try {
    const {
      search = "",
      missingMetaTitle,
      missingMetaDescription,
      missingH1,
      missingDescription,
      faqMissing,
      status,
      parentId,
    } = req.query;

    // Admin management includes seeded, legacy, and admin-created categories.
    const filter = {};

    if (search.trim()) {
      filter.$or = [
        { name: { $regex: search.trim(), $options: "i" } },
        { slug: { $regex: search.trim(), $options: "i" } },
      ];
    }

    if (missingMetaTitle === "true") {
      filter.metaTitle = "";
    }

    if (missingMetaDescription === "true") {
      filter.metaDescription = "";
    }

    if (missingH1 === "true") {
      filter.h1Heading = "";
    }

    if (missingDescription === "true") {
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { shortDescription: "" },
            { longDescription: "" },
          ],
        },
      ];
    }

    if (faqMissing === "true") {
      filter.$expr = {
        $eq: [{ $size: { $ifNull: ["$faqs", []] } }, 0],
      };
    }

    if (status === "active") filter.isActive = true;
    if (status === "inactive") filter.isActive = false;

    if (parentId === "root") {
      filter.parentCategory = null;
    } else if (parentId && isValidId(parentId)) {
      filter.parentCategory = parentId;
    }

    const categories = await Category.find(filter)
      .populate("parentCategory", "name slug")
      .sort({ sortOrder: 1, name: 1 })
      .lean();

    const productCounts = await Product.aggregate([
      {
        $group: {
          _id: "$category",
          total: { $sum: 1 },
          active: {
            $sum: {
              $cond: [{ $eq: ["$status", "active"] }, 1, 0],
            },
          },
          inactive: {
            $sum: {
              $cond: [{ $eq: ["$status", "inactive"] }, 1, 0],
            },
          },
          pending: {
            $sum: {
              $cond: [{ $eq: ["$status", "pending"] }, 1, 0],
            },
          },
        },
      },
    ]);

    const countMap = new Map(
      productCounts.map((item) => [
        item._id.toString(),
        {
          total: item.total,
          active: item.active,
          inactive: item.inactive,
          pending: item.pending,
        },
      ])
    );

    const enrichedCategories = categories.map((category) => ({
      ...category,
      productCount: countMap.get(category._id.toString()) || {
        total: 0,
        active: 0,
        inactive: 0,
        pending: 0,
      },
    }));

    const categoryMap = new Map();

    enrichedCategories.forEach((category) => {
      categoryMap.set(category._id.toString(), {
        ...category,
        subcategories: [],
      });
    });

    const tree = [];

    categoryMap.forEach((category) => {
      const parentId = category.parentCategory?._id?.toString();

      if (parentId && categoryMap.has(parentId)) {
        categoryMap.get(parentId).subcategories.push(category);
      } else if (!parentId) {
        tree.push(category);
      }
    });

    res.status(200).json({
      success: true,
      count: enrichedCategories.length,
      data: tree,
    });
  } catch (error) {
    console.error("Admin get categories error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch admin categories",
    });
  }
};

// ==========================================
// 4. ADMIN: GET SINGLE CATEGORY
// ==========================================

export const getAdminCategoryById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const category = await Category.findById(id)
      .populate("parentCategory", "name slug");

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const productCount = await Product.countDocuments({
      category: category._id,
    });

    res.status(200).json({
      success: true,
      data: {
        ...category.toObject(),
        productCount,
      },
    });
  } catch (error) {
    console.error("Admin get category error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch category.",
    });
  }
};

// ==========================================
// 5. ADMIN: CREATE CATEGORY / SUBCATEGORY
// ==========================================

export const createCategory = async (req, res) => {
  try {
    const {
      name,
      parentCategory,
      slug,
      h1Heading,
      metaTitle,
      metaDescription,
      shortDescription,
      longDescription,
      description,
      image,
      imageAlt,
      icon,
      isActive,
      sortOrder,
      faqs,
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Category name is required.",
      });
    }

    // Check database duplicates
    if (await isDuplicateName(name)) {
      return res.status(409).json({
        success: false,
        message: "This category name already exists.",
      });
    }

    const parentError = await validateParentCategory(parentCategory);

    if (parentError) {
      return res.status(400).json({
        success: false,
        message: parentError,
      });
    }

    const finalSlug = slugify(slug || name);

    if (!finalSlug) {
      return res.status(400).json({
        success: false,
        message: "Valid slug is required.",
      });
    }

    const existingSlug = await Category.findOne({
      slug: finalSlug,
    });

    if (existingSlug) {
      return res.status(409).json({
        success: false,
        message: "This slug already exists.",
      });
    }

    if (faqs?.length) {
      const faqError = await checkDuplicateFAQs(faqs);

      if (faqError) {
        return res.status(409).json({
          success: false,
          message: faqError,
        });
      }
    }

    const category = await Category.create({
      name: name.trim(),
      parentCategory: parentCategory || null,
      slug: finalSlug,
      h1Heading: h1Heading || "",
      metaTitle: metaTitle || "",
      metaDescription: metaDescription || "",
      shortDescription: shortDescription || "",
      longDescription: longDescription || "",
      description: description || shortDescription || "",
      image: image || "",
      imageAlt: imageAlt || "",
      icon: icon || "",
      isActive: isActive !== undefined ? isActive : true,
      sortOrder: Number(sortOrder) || 0,
      faqs: faqs || [],
      createdByAdmin: true,
    });

    res.status(201).json({
      success: true,
      message: parentCategory
        ? "Subcategory created successfully."
        : "Category created successfully.",
      data: category,
    });
  } catch (error) {
    console.error("Create category error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Category name or slug already exists.",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to create category.",
    });
  }
};

// ==========================================
// 6. ADMIN: UPDATE CATEGORY
// ==========================================

export const updateCategory = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const allowedFields = [
      "name",
      "h1Heading",
      "metaTitle",
      "metaDescription",
      "shortDescription",
      "longDescription",
      "description",
      "image",
      "imageAlt",
      "icon",
      "isActive",
      "sortOrder",
    ];

    if (req.body.name !== undefined) {
      if (!req.body.name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Category name cannot be empty.",
        });
      }

      if (await isDuplicateName(req.body.name, id)) {
        return res.status(409).json({
          success: false,
          message: "This category name already exists.",
        });
      }
    }

    if (req.body.slug !== undefined) {
      const newSlug = slugify(req.body.slug);

      const existingSlug = await Category.findOne({
        slug: newSlug,
        _id: { $ne: id },
      });

      if (existingSlug) {
        return res.status(409).json({
          success: false,
          message: "This slug already exists.",
        });
      }

      category.slug = newSlug;
    }

    if (req.body.parentCategory !== undefined) {
      const parentError = await validateParentCategory(
        req.body.parentCategory,
        id
      );

      if (parentError) {
        return res.status(400).json({
          success: false,
          message: parentError,
        });
      }

      category.parentCategory = req.body.parentCategory || null;
    }

    if (req.body.faqs !== undefined) {
      const faqError = await checkDuplicateFAQs(
        req.body.faqs,
        id
      );

      if (faqError) {
        return res.status(409).json({
          success: false,
          message: faqError,
        });
      }

      category.faqs = req.body.faqs;
    }

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        category[field] = req.body[field];
      }
    });

    await category.save();

    res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: category,
    });
  } catch (error) {
    console.error("Update category error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Category name or slug already exists.",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to update category.",
    });
  }
};
// ==========================================
// 7. ADMIN: DELETE CATEGORY
// ==========================================

export const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { moveProductsTo } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const childCount = await Category.countDocuments({
      parentCategory: id,
    });

    if (childCount > 0) {
      return res.status(409).json({
        success: false,
        message: "Please move or delete all subcategories first.",
        childCount,
      });
    }

    const productCount = await Product.countDocuments({
      category: id,
    });

    if (productCount > 0 && !moveProductsTo) {
      return res.status(409).json({
        success: false,
        requiresProductMove: true,
        message: `This category contains ${productCount} products. Select another category before deleting.`,
        productCount,
      });
    }

    if (productCount > 0) {
      if (!isValidId(moveProductsTo)) {
        return res.status(400).json({
          success: false,
          message: "Valid destination category is required.",
        });
      }

      if (moveProductsTo === id) {
        return res.status(400).json({
          success: false,
          message: "Cannot move products to the same category.",
        });
      }

      const targetCategory = await Category.findById(moveProductsTo);

      if (!targetCategory) {
        return res.status(404).json({
          success: false,
          message: "Destination category not found.",
        });
      }

      await Product.updateMany(
        { category: id },
        { $set: { category: moveProductsTo } }
      );
    }

    await Category.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
      movedProducts: productCount,
    });
  } catch (error) {
    console.error("Delete category error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete category.",
    });
  }
};

// ==========================================
// 8. ADMIN: UPDATE CATEGORY STATUS
// ==========================================

export const updateCategoryStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false.",
      });
    }

    const category = await Category.findOneAndUpdate(
      { _id: id },
      { $set: { isActive } },
      { new: true, runValidators: true }
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    // When a parent is deactivated, hide its subcategories too
    if (!isActive) {
      await Category.updateMany(
        { parentCategory: id },
        { $set: { isActive: false } }
      );
    }

    res.status(200).json({
      success: true,
      message: "Category status updated successfully.",
      data: category,
    });
  } catch (error) {
    console.error("Update category status error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update category status.",
    });
  }
};

// ==========================================
// 9. ADMIN: ADD FAQ
// ==========================================

export const addCategoryFAQ = async (req, res) => {
  try {
    const { id } = req.params;
    const { question, answer } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    if (!question?.trim() || !answer?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Question and answer are required.",
      });
    }

    const faqError = await checkDuplicateFAQs([
      { question, answer },
    ]);

    if (faqError) {
      return res.status(409).json({
        success: false,
        message: faqError,
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    category.faqs.push({
      question: question.trim(),
      answer,
      isVisible: true,
      sortOrder: category.faqs.length,
    });

    await category.save();

    res.status(201).json({
      success: true,
      message: "FAQ added successfully.",
      data: category.faqs,
    });
  } catch (error) {
    console.error("Add FAQ error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to add FAQ.",
    });
  }
};

// ==========================================
// 10. ADMIN: UPDATE FAQ
// ==========================================

export const updateCategoryFAQ = async (req, res) => {
  try {
    const { id, faqId } = req.params;
    const { question, answer, isVisible } = req.body;

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const faq = category.faqs.id(faqId);

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: "FAQ not found.",
      });
    }

    if (question !== undefined) {
      const duplicate = await Category.find({
        _id: { $ne: id },
        "faqs.question": { $exists: true },
      }).select("faqs");

      const normalized = normalizeQuestion(question);

      const duplicateFound = duplicate.some((item) =>
        item.faqs.some(
          (existing) =>
            normalizeQuestion(existing.question) === normalized
        )
      );

      const sameCategoryDuplicate = category.faqs.some(
        (existing) =>
          existing._id.toString() !== faqId &&
          normalizeQuestion(existing.question) === normalized
      );

      if (duplicateFound || sameCategoryDuplicate) {
        return res.status(409).json({
          success: false,
          message: "This FAQ question already exists.",
        });
      }

      faq.question = question.trim();
    }

    if (answer !== undefined) faq.answer = answer;
    if (isVisible !== undefined) faq.isVisible = isVisible;

    await category.save();

    res.status(200).json({
      success: true,
      message: "FAQ updated successfully.",
      data: category.faqs,
    });
  } catch (error) {
    console.error("Update FAQ error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update FAQ.",
    });
  }
};

// ==========================================
// 11. ADMIN: DELETE FAQ
// ==========================================

export const deleteCategoryFAQ = async (req, res) => {
  try {
    const { id, faqId } = req.params;

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const faq = category.faqs.id(faqId);

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: "FAQ not found.",
      });
    }

    faq.deleteOne();

    await category.save();

    res.status(200).json({
      success: true,
      message: "FAQ deleted successfully.",
      data: category.faqs,
    });
  } catch (error) {
    console.error("Delete FAQ error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete FAQ.",
    });
  }
};

// ==========================================
// 12. ADMIN: FAQ DRAG & DROP ORDER
// ==========================================

export const updateCategoryFAQOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { faqIds } = req.body;

    if (!Array.isArray(faqIds)) {
      return res.status(400).json({
        success: false,
        message: "faqIds must be an array.",
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    if (
      faqIds.length !== category.faqs.length ||
      new Set(faqIds).size !== faqIds.length ||
      faqIds.some(
        (faqId) => !category.faqs.id(faqId)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid FAQ ordering.",
      });
    }

    faqIds.forEach((faqId, index) => {
      const faq = category.faqs.id(faqId);
      faq.sortOrder = index;
    });

    await category.save();

    category.faqs.sort((a, b) => a.sortOrder - b.sortOrder);

    res.status(200).json({
      success: true,
      message: "FAQ order updated successfully.",
      data: category.faqs,
    });
  } catch (error) {
    console.error("FAQ order error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update FAQ order.",
    });
  }
};