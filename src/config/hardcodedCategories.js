// Existing frontend hardcoded categories.
// Do not create these categories again from Admin.

export const HARDCODED_CATEGORY_NAMES = [
  "Industrial Machinery",
  "Automobile & Auto Parts",
  "Electrical & Electronics",
  "Construction & Building Materials",
  "Tools & Hardware",
  "Safety & Security",
  "Agriculture & Farming",
  "Food Processing Machinery",
  "Packaging & Printing",
  "Chemicals",
  "Pharmaceuticals & Medical",
  "Textiles & Garments",
  "Plastic & Rubber",
  "Metals & Metal Products",
  "Welding & Fabrication",
  "Pumps & Motors",
  "Valves & Pipes",
  "HVAC & Refrigeration",
  "Material Handling",
  "Laboratory Equipment",
  "Renewable Energy",
  "Batteries & Power Solutions",
  "IT & Computer Hardware",
  "Telecommunication",
  "Office Supplies & Equipment",
  "Furniture",
  "Home Appliances",
  "Industrial Automation",
  "Robotics",
  "Instrumentation & Control",
  "Material & Handling Equipment",
  "Cleaning & Maintenance",
  "Water Treatment & Waste Management",
  "Mining & Quarrying",
  "Petroleum & Oil Equipment",
  "Renewable & Environmental Solutions",
  "Woodworking Machinery",
  "Glass & Ceramics",
  "Leather & Footwear",
  "Paper & Pulp",
  "Hospitality & Hotel Supplies",
  "Restaurant & Commercial Kitchen",
  "Medical & Hospital Equipment",
  "Beauty & Personal Care",
  "Gems, Jewellery & Handicrafts",
  "Apparel & Fashion",
  "Sports & Fitness",
  "Toys & Games",
  "Electrical Cables & Wires",
  "Industrial Supplies",
];

export const normalizeCategoryName = (name = "") =>
  name.trim().replace(/\s+/g, " ").toLowerCase();

export const isHardcodedCategory = (name) => {
  const normalized = normalizeCategoryName(name);

  return HARDCODED_CATEGORY_NAMES.some(
    (category) => normalizeCategoryName(category) === normalized
  );
};