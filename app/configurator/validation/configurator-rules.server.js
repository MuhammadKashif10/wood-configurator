const FINISHES_BY_MATERIAL = {
  "material-type-10": ["unfinished"],
  walnut: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut", "espresso"],
  "white-oak": ["unfinished", "clear-matte", "clear-satin", "natural-oil", "whitewash"],
  "red-oak": ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut"],
  maple: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "whitewash"],
  cherry: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut"],
  ash: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "whitewash", "blackened"],
  hickory: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut"],
  mahogany: ["unfinished", "clear-matte", "clear-satin", "dark-walnut", "espresso"],
  pine: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut", "whitewash"],
  alder: ["unfinished", "clear-matte", "clear-satin", "natural-oil", "dark-walnut", "espresso"],
};

const PRODUCT_TYPE_RULES = {
  slab: {
    label: "Slab",
    width: { min: 9, max: 96 },
    depth: { min: 3, max: 28 },
    thicknesses: ["0.5", "0.75", "1", "1.5", "1.75", "2", "2.1-4", "4.1-6"],
  },
  "shelf-with-hardware": {
    label: "Shelf with hardware",
    width: { min: 9, max: 72 },
    depth: { min: 6, max: 16 },
    thicknesses: ["0.5", "0.75", "1", "1.5", "1.75", "2", "2.1-4", "4.1-6"],
  },
};

const THICKNESS_RANGES = {
  "2.1-4": { min: 2.1, max: 4 },
  "4.1-6": { min: 4.1, max: 6 },
};

const DEPTH_BUCKETS = [
  { min: 3, max: 6, key: "3-6" },
  { min: 7, max: 12, key: "6.1-12" },
  { min: 13, max: 16, key: "12.1-16" },
  { min: 17, max: 20, key: "16.1-20" },
  { min: 21, max: 24, key: "20.1-24" },
  { min: 25, max: 28, key: "24.1-28" },
];

const ALLOWED_FRACTIONS = new Set([
  0,
  0.0625,
  0.125,
  0.1875,
  0.25,
  0.3125,
  0.375,
  0.4375,
  0.5,
  0.5625,
  0.625,
  0.6875,
  0.75,
  0.8125,
  0.875,
  0.9375,
]);

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const sanitizeSlug = (value, fieldName, errors) => {
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`${fieldName} is required.`);
    return "";
  }

  const normalized = value.trim().toLowerCase();

  if (!slugPattern.test(normalized)) {
    errors.push(`${fieldName} has an invalid format.`);
    return "";
  }

  return normalized;
};

const sanitizeNumber = (value, fieldName, errors) => {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    errors.push(`${fieldName} must be a number.`);
    return undefined;
  }

  return number;
};

const isAllowedFraction = (value) => ALLOWED_FRACTIONS.has(value);

const totalMeasurement = (whole, fraction) => whole + fraction;

const findDepthBucket = (depth) => {
  const roundedDepth = Math.ceil(depth);

  return DEPTH_BUCKETS.find(
    (bucket) => roundedDepth >= bucket.min && roundedDepth <= bucket.max,
  )?.key;
};

const validateWholeAndFraction = ({ whole, fraction, label, range, errors }) => {
  if (!Number.isInteger(whole)) {
    errors.push(`${label} whole inches must be a whole number.`);
    return;
  }

  if (!isAllowedFraction(fraction)) {
    errors.push(`${label} fraction is not allowed.`);
    return;
  }

  const total = totalMeasurement(whole, fraction);

  if (total < range.min || total > range.max) {
    errors.push(`${label} must be between ${range.min} and ${range.max} inches.`);
  }
};

export const validateConfiguratorSelection = (payload = {}) => {
  const errors = [];
  const material = sanitizeSlug(payload.material, "Material", errors);
  const finish = sanitizeSlug(payload.finish, "Finish", errors);
  const productType = sanitizeSlug(payload.productType, "Product type", errors);
  const thickness = String(payload.thickness ?? "").trim();
  const widthWhole = sanitizeNumber(payload.widthWhole, "Width whole inches", errors);
  const widthFraction = sanitizeNumber(payload.widthFraction ?? 0, "Width fraction", errors);
  const depthWhole = sanitizeNumber(payload.depthWhole, "Depth whole inches", errors);
  const depthFraction = sanitizeNumber(payload.depthFraction ?? 0, "Depth fraction", errors);

  if (!thickness) {
    errors.push("Thickness is required.");
  }

  const allowedFinishes = FINISHES_BY_MATERIAL[material] ?? [];
  const productRules = PRODUCT_TYPE_RULES[productType];

  if (material && !FINISHES_BY_MATERIAL[material]) {
    errors.push("Selected material is not available.");
  }

  if (finish && !allowedFinishes.includes(finish)) {
    errors.push("Selected finish is not available for this material.");
  }

  if (productType && !productRules) {
    errors.push("Selected product type is not available.");
  }

  if (productRules && thickness && !productRules.thicknesses.includes(thickness)) {
    errors.push(`${productRules.label} is not available in the selected thickness.`);
  }

  const thicknessRange = THICKNESS_RANGES[thickness];
  const thicknessMeasurement = thicknessRange ? undefined : Number(thickness);

  // Range selections are priced by thicknessKey only. The shopper's exact
  // thickness is kept as a line item property for order/manufacturing display.

  if (!thicknessRange && !Number.isFinite(thicknessMeasurement)) {
    errors.push("Thickness has an invalid format.");
  }

  if (productRules && Number.isFinite(widthWhole) && Number.isFinite(widthFraction)) {
    validateWholeAndFraction({
      whole: widthWhole,
      fraction: widthFraction,
      label: "Width",
      range: productRules.width,
      errors,
    });
  }

  if (productRules && Number.isFinite(depthWhole) && Number.isFinite(depthFraction)) {
    validateWholeAndFraction({
      whole: depthWhole,
      fraction: depthFraction,
      label: "Depth",
      range: productRules.depth,
      errors,
    });
  }

  const width = Number.isFinite(widthWhole) && Number.isFinite(widthFraction)
    ? totalMeasurement(widthWhole, widthFraction)
    : undefined;
  const depth = Number.isFinite(depthWhole) && Number.isFinite(depthFraction)
    ? totalMeasurement(depthWhole, depthFraction)
    : undefined;
  const depthBucket = Number.isFinite(depth) ? findDepthBucket(depth) : undefined;

  if (Number.isFinite(depth) && !depthBucket) {
    errors.push("Selected depth does not map to a pricing range.");
  }

  return {
    errors,
    isValid: errors.length === 0,
    normalized: {
      material,
      finish,
      productType,
      thicknessKey: thickness,
      thicknessMeasurement,
      width,
      widthPricingInches: Number.isFinite(width) ? Math.ceil(width) : undefined,
      depth,
      depthBucket,
    },
  };
};
