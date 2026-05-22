(() => {
  const PILOT_AVAILABLE_MATERIALS = ["material-type-10"];
  const PILOT_PRICED_THICKNESSES_BY_PRODUCT_TYPE = {
    slab: ["1.75", "2", "2.1-4", "4.1-6"],
    "shelf-with-hardware": ["1.75", "2", "2.1-4", "4.1-6"],
  };
  const PILOT_THICKNESS_COMING_SOON_MESSAGE = "This thickness is coming soon.";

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
    "2.1-4": { minWhole: 2, maxWhole: 4 },
    "4.1-6": { minWhole: 4, maxWhole: 6 },
  };

  const DEPTH_BUCKETS = [
    { min: 3, max: 6, key: "3-6" },
    { min: 7, max: 12, key: "6.1-12" },
    { min: 13, max: 16, key: "12.1-16" },
    { min: 17, max: 20, key: "16.1-20" },
    { min: 21, max: 24, key: "20.1-24" },
    { min: 25, max: 28, key: "24.1-28" },
  ];

  const toNumber = (value) => {
    if (value === "" || value === null || value === undefined) {
      return undefined;
    }

    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  };

  const totalMeasurement = (whole, fraction) => {
    const wholeNumber = toNumber(whole);

    if (wholeNumber === undefined) {
      return undefined;
    }

    return wholeNumber + (toNumber(fraction) ?? 0);
  };

  const fractionToNumber = (fraction) => {
    if (!fraction || fraction === "0") {
      return 0;
    }

    const [numerator, denominator] = String(fraction).split("/").map(Number);

    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
      return undefined;
    }

    return numerator / denominator;
  };

  const findDepthBucket = (depth) => {
    if (depth === undefined) {
      return undefined;
    }

    const roundedDepth = Math.ceil(depth);
    const mappedBucket = DEPTH_BUCKETS.find(
      (bucket) => roundedDepth >= bucket.min && roundedDepth <= bucket.max,
    )?.key;

    if (window.WoodConfiguratorDebug === true) {
      console.debug("Wood Configurator depth bucket mapping", {
      depthInput: depth,
      roundedDepth,
      mappedBucket,
      });
    }

    return mappedBucket;
  };

  const getProductRules = (productType) => PRODUCT_TYPE_RULES[productType];

  const getAllowedFinishes = (material) => FINISHES_BY_MATERIAL[material] ?? [];

  const getPilotPricedThicknesses = (productType) =>
    PILOT_PRICED_THICKNESSES_BY_PRODUCT_TYPE[productType] ?? [];

  const isPilotThicknessPriced = (productType, thickness) =>
    getPilotPricedThicknesses(productType).includes(thickness);

  const getAllowedThicknesses = (productType) =>
    (getProductRules(productType)?.thicknesses ?? []).filter((thickness) =>
      isPilotThicknessPriced(productType, thickness),
    );

  const isWholeInRange = (whole, range) => {
    const value = toNumber(whole);
    return value !== undefined && value >= range.min && value <= range.max;
  };

  const isFractionAllowed = (whole, fraction, range) => {
    const total = totalMeasurement(whole, fraction);
    return total !== undefined && total >= range.min && total <= range.max;
  };

  const getNormalizedSelection = (state) => {
    const width = totalMeasurement(state.widthWhole, state.widthFraction);
    const depth = totalMeasurement(state.depthWhole, state.depthFraction);
    const exactThickness = toNumber(state.thickness);

    return {
      width,
      widthPricingInches: width === undefined ? undefined : Math.ceil(width),
      depth,
      depthBucket: depth === undefined ? undefined : findDepthBucket(depth),
      thickness: exactThickness,
      thicknessBucket: state.thickness,
    };
  };

  const validate = (state) => {
    const errors = [];
    const rules = getProductRules(state.productType);
    const normalized = getNormalizedSelection(state);
    const allowedFinishes = getAllowedFinishes(state.material);
    const allowedThicknesses = getAllowedThicknesses(state.productType);

    if (state.material && state.finish && !allowedFinishes.includes(state.finish)) {
      errors.push("Selected finish is not available for this material.");
    }

    if (state.productType && !rules) {
      errors.push("Selected product type is not available.");
    }

    if (rules && state.thickness && !rules.thicknesses.includes(state.thickness)) {
      errors.push(`${rules.label} is not available in the selected thickness.`);
    } else if (state.thickness && !allowedThicknesses.includes(state.thickness)) {
      errors.push(PILOT_THICKNESS_COMING_SOON_MESSAGE);
    }

    const thicknessRange = THICKNESS_RANGES[state.thickness];

    if (thicknessRange) {
      const whole = toNumber(state.exactThicknessWhole);
      const fraction = fractionToNumber(state.exactThicknessFraction);

      if (whole === undefined) {
        errors.push("Please select exact thickness.");
      } else if (whole < thicknessRange.minWhole || whole > thicknessRange.maxWhole) {
        errors.push("Please select exact thickness.");
      } else if (fraction === undefined) {
        errors.push("Please select exact thickness.");
      } else if (whole === thicknessRange.maxWhole && fraction !== 0) {
        errors.push("Please select exact thickness.");
      }
    }

    if (rules && state.widthWhole) {
      if (!isWholeInRange(state.widthWhole, rules.width)) {
        errors.push(`${rules.label} width must be ${rules.width.min}-${rules.width.max} inches.`);
      } else if (!isFractionAllowed(state.widthWhole, state.widthFraction, rules.width)) {
        errors.push(`${rules.label} width cannot exceed ${rules.width.max} inches.`);
      }
    }

    if (rules && state.depthWhole) {
      if (!isWholeInRange(state.depthWhole, rules.depth)) {
        errors.push(`${rules.label} depth must be ${rules.depth.min}-${rules.depth.max} inches.`);
      } else if (!isFractionAllowed(state.depthWhole, state.depthFraction, rules.depth)) {
        errors.push(`${rules.label} depth cannot exceed ${rules.depth.max} inches.`);
      }
    }

    if (state.depthWhole && normalized.depthBucket === undefined) {
      errors.push("Selected depth does not map to a pricing range.");
    }

    return {
      errors,
      isValid: errors.length === 0,
      normalized,
    };
  };

  window.WoodConfiguratorRules = {
    pilotAvailableMaterials: PILOT_AVAILABLE_MATERIALS,
    pilotPricedThicknessesByProductType: PILOT_PRICED_THICKNESSES_BY_PRODUCT_TYPE,
    pilotThicknessComingSoonMessage: PILOT_THICKNESS_COMING_SOON_MESSAGE,
    finishesByMaterial: FINISHES_BY_MATERIAL,
    productTypeRules: PRODUCT_TYPE_RULES,
    thicknessRanges: THICKNESS_RANGES,
    getAllowedFinishes,
    getAllowedThicknesses,
    getPilotPricedThicknesses,
    getProductRules,
    isPilotThicknessPriced,
    isFractionAllowed,
    validate,
  };
})();
