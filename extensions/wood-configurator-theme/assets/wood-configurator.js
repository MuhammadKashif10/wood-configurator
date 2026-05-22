(() => {
  const LOOKUP_DELAY_MS = 350;
  const FETCH_TIMEOUT_MS = 10000;
  const DEBUG_LOGS = window.WoodConfiguratorDebug === true;
  const DEDICATED_CONFIGURATOR_PRODUCT_HANDLE = "wood-configurator-custom-order";
  const PILOT_UNAVAILABLE_MESSAGE =
    "Pricing is currently available for Material Type 10 only in this test dataset.";
  const REQUIRED_PRICING_INPUTS = [
    "material",
    "finish",
    "productType",
    "thickness",
    "exactThicknessWhole",
    "exactThicknessFraction",
    "widthWhole",
    "widthFraction",
    "depthWhole",
    "depthFraction",
  ];
  const PRICING_INPUTS = [
    "material",
    "finish",
    "productType",
    "thickness",
    "widthWhole",
    "widthFraction",
    "depthWhole",
    "depthFraction",
  ];
  const lookupTimers = new WeakMap();
  const lookupControllers = new WeakMap();
  const lastLookupKeys = new WeakMap();
  const latestPriceResults = new WeakMap();
  const preparedCartVariants = new WeakMap();
  const nativeHiddenElements = new WeakMap();
  const cartAddAttempts = new WeakMap();
  const ADD_BUTTON_LABEL = "Add configured item to cart";
  const ADD_BUTTON_LOADING_LABEL = "Adding configured item...";
  let cartAddAttemptSequence = 0;
  let rules = window.WoodConfiguratorRules;

  const logInfo = (...args) => {
    if (DEBUG_LOGS) {
      console.info(...args);
    }
  };

  logInfo("Wood Configurator script loaded");

  const VALUE_NORMALIZERS = {
    material: {
      "material type 10": "material-type-10",
      "material-type-10": "material-type-10",
    },
    finish: {
      unfinished: "unfinished",
    },
    productType: {
      slab: "slab",
      "shelf with hardware": "shelf-with-hardware",
      "shelf-with-hardware": "shelf-with-hardware",
    },
    thickness: {
      "1/2 in": "0.5",
      "0.5 in": "0.5",
      "0.5": "0.5",
      "3/4 in": "0.75",
      "0.75 in": "0.75",
      "0.75": "0.75",
      "1 in": "1",
      "1": "1",
      "1 1/4 in": "1.25",
      "1.25": "1.25",
      "1 1/2 in": "1.5",
      "1.5": "1.5",
      "1 3/4 in": "1.75",
      "1.75": "1.75",
      "2 in": "2",
      "2": "2",
      "2.1-4 in": "2.1-4",
      "2.1-4": "2.1-4",
      "4.1-6 in": "4.1-6",
      "4.1-6": "4.1-6",
    },
  };

  const getInput = (block, name) => block.querySelector(`[data-input="${name}"]`);

  const getAddButton = (block) => block.querySelector("[data-configurator-add]");

  const getChoiceInputs = (block, name) =>
    Array.from(block.querySelectorAll(`[data-choice-input="${name}"]`));

  const getBlocks = (root = document) => {
    if (root.matches?.("[data-wood-configurator]")) {
      return [root];
    }

    return Array.from(root.querySelectorAll?.("[data-wood-configurator]") ?? []);
  };

  const getSelectedPricingValue = (block, name) => {
    const input = getInput(block, name);
    const selectedOption = input?.selectedOptions?.[0];
    const rawValue = selectedOption?.dataset.pricingValue || input?.value || "";
    const normalizedKey = String(rawValue).trim().toLowerCase();

    return VALUE_NORMALIZERS[name]?.[normalizedKey] ?? rawValue;
  };

  const getFieldName = (element) =>
    element?.dataset?.input || element?.dataset?.choiceInput || element?.name || element?.id || "unknown";

  const setEnabled = (element, enabled) => {
    if (!element) {
      return;
    }

    const wasDisabled = element.disabled;
    element.disabled = !enabled;

    if (enabled && wasDisabled) {
      logInfo("Configurator field enabled", {
        field: getFieldName(element),
      });
    }
  };

  const setHidden = (element, hidden) => {
    if (!element) {
      return;
    }

    element.hidden = hidden;
  };

  const setPriceState = (block, state, message) => {
    const priceContainer = block.querySelector("[data-price-state]");
    const status = block.querySelector("[data-status]");

    if (priceContainer) {
      priceContainer.dataset.priceState = state;
    }

    if (status) {
      status.textContent = message;
    }
  };

  const syncAddButton = (block, options = {}) => {
    const button = getAddButton(block);

    if (!button) {
      return;
    }

    const hasPriceToken = Boolean(latestPriceResults.get(block)?.priceToken);
    const isLoading = Boolean(options.loading);

    button.disabled = isLoading || !hasPriceToken;
    button.textContent = isLoading ? ADD_BUTTON_LOADING_LABEL : ADD_BUTTON_LABEL;
  };

  const getSelectedQuantity = (block) => {
    const input = block.querySelector("[data-quantity-input]");
    const quantity = Math.max(1, Math.floor(Number(input?.value) || 1));

    if (input && input.value !== String(quantity)) {
      input.value = String(quantity);
    }

    return quantity;
  };

  const beginCartAddAttempt = (block) => {
    cartAddAttemptSequence += 1;
    cartAddAttempts.set(block, cartAddAttemptSequence);
    preparedCartVariants.delete(block);
    return cartAddAttemptSequence;
  };

  const isCurrentCartAddAttempt = (block, attemptId) =>
    cartAddAttempts.get(block) === attemptId;

  const showInitError = (block, message, error) => {
    console.error(message, error ?? "");
    setPriceState(block, "error", message);
  };

  const setOptionsEnabled = (select, isAllowed) => {
    if (!select) {
      return;
    }

    Array.from(select.options).forEach((option) => {
      if (option.value === "") {
        option.disabled = false;
        return;
      }

      option.disabled = !isAllowed(option.value);
    });
  };

  const syncChoiceControls = (block, name) => {
    const select = getInput(block, name);

    getChoiceInputs(block, name).forEach((choice) => {
      const option = select
        ? Array.from(select.options).find((selectOption) => selectOption.value === choice.value)
        : null;

      const isEnabled = Boolean(select && !select.disabled && option && !option.disabled);

      choice.checked = Boolean(select?.value && select.value === choice.value);
      setEnabled(choice, isEnabled);
    });
  };

  const ensureSelectedOptionIsAllowed = (select, options = {}) => {
    if (!select || !select.value) {
      return;
    }

    if (select.selectedOptions[0]?.disabled) {
      if (options.preserveDisabledSelection) {
        return;
      }

      select.value = "";
    }
  };

  const setFractionOptions = (select, whole, range) => {
    if (!select || !range) {
      return;
    }

    Array.from(select.options).forEach((option) => {
      option.disabled = !rules.isFractionAllowed(whole, option.value, range);
    });

    if (select.selectedOptions[0]?.disabled) {
      select.value = "0";
    }
  };

  const markPilotMaterialOptions = (block) => {
    const material = getInput(block, "material");
    const availableMaterials = rules.pilotAvailableMaterials;

    if (!material || !Array.isArray(availableMaterials) || availableMaterials.length === 0) {
      return;
    }

    Array.from(material.options).forEach((option) => {
      if (!option.value || availableMaterials.includes(option.value) || option.dataset.pilotMarked === "true") {
        return;
      }

      option.textContent = `${option.textContent} (Coming soon)`;
      option.dataset.pilotMarked = "true";
    });
  };

  const markPilotThicknessOptions = (block) => {
    const thickness = getInput(block, "thickness");
    const productType = getSelectedPricingValue(block, "productType");
    const pricedThicknesses = rules.getPilotPricedThicknesses?.(productType) ?? [];

    if (!thickness) {
      return;
    }

    Array.from(thickness.options).forEach((option) => {
      if (!option.dataset.baseLabel) {
        option.dataset.baseLabel = option.textContent;
      }

      if (!option.value) {
        return;
      }

      const isComingSoon = !pricedThicknesses.includes(option.value);

      option.textContent = isComingSoon
        ? `${option.dataset.baseLabel} - Coming Soon`
        : option.dataset.baseLabel;
    });
  };

  const isRangeThickness = (thickness) =>
    Boolean(rules.thicknessRanges?.[thickness]);

  const getFractionNumerator = (fraction) => {
    if (!fraction || fraction === "0") {
      return 0;
    }

    const numerator = Number(String(fraction).split("/")[0]);
    return Number.isFinite(numerator) ? numerator : undefined;
  };

  const setExactThicknessOptions = (block, thicknessValue) => {
    const exactThickness = block.querySelector("[data-exact-thickness]");
    const exactWhole = getInput(block, "exactThicknessWhole");
    const exactFraction = getInput(block, "exactThicknessFraction");
    const range = rules.thicknessRanges?.[thicknessValue];

    setHidden(exactThickness, !range);
    setEnabled(exactWhole, Boolean(range));
    setEnabled(exactFraction, Boolean(range && exactWhole?.value));

    if (!exactWhole || !exactFraction) {
      return;
    }

    Array.from(exactWhole.options).forEach((option) => {
      option.disabled = Boolean(option.value) && Boolean(range) &&
        (Number(option.value) < range.minWhole || Number(option.value) > range.maxWhole);
    });

    if (!range) {
      exactWhole.value = "";
      exactFraction.value = "0";
      return;
    }

    if (
      exactWhole.value &&
      (Number(exactWhole.value) < range.minWhole || Number(exactWhole.value) > range.maxWhole)
    ) {
      exactWhole.value = "";
    }

    const maxWholeSelected = Number(exactWhole.value) === range.maxWhole;

    Array.from(exactFraction.options).forEach((option) => {
      option.disabled = maxWholeSelected && option.value !== "0";
    });

    if (maxWholeSelected) {
      exactFraction.value = "0";
    }

    setEnabled(exactFraction, Boolean(range && exactWhole.value && !maxWholeSelected));
  };

  const getBlockState = (block) => ({
    material: getSelectedPricingValue(block, "material"),
    finish: getSelectedPricingValue(block, "finish"),
    productType: getSelectedPricingValue(block, "productType"),
    thickness: getSelectedPricingValue(block, "thickness"),
    exactThicknessWhole: getInput(block, "exactThicknessWhole")?.value ?? "",
    exactThicknessFraction: getInput(block, "exactThicknessFraction")?.value ?? "0",
    widthWhole: getInput(block, "widthWhole")?.value ?? "",
    widthFraction: getInput(block, "widthFraction")?.value ?? "0",
    depthWhole: getInput(block, "depthWhole")?.value ?? "",
    depthFraction: getInput(block, "depthFraction")?.value ?? "0",
  });

  const isSelectionReady = (state, validation) => {
    return getMissingRequiredFields(state, validation).length === 0;
  };

  const isPilotMaterialAvailable = (material) => {
    const availableMaterials = rules.pilotAvailableMaterials;

    if (!Array.isArray(availableMaterials) || availableMaterials.length === 0) {
      return true;
    }

    return availableMaterials.includes(material);
  };

  const getMissingRequiredFields = (state, validation) => {
    const missingFields = [];

    if (!state.material) missingFields.push("material");
    if (!state.finish) missingFields.push("finish");
    if (!state.productType) missingFields.push("productType");
    if (!state.thickness) missingFields.push("thickness");
    if (isRangeThickness(state.thickness) && !state.exactThicknessWhole) {
      missingFields.push("exactThickness");
    }
    if (!state.widthWhole) missingFields.push("widthWhole");
    if (!state.depthWhole) missingFields.push("depthWhole");
    if (!validation.isValid) missingFields.push("validation");

    return missingFields;
  };

  const getLookupPayload = (state) => {
    // Exact thickness is intentionally not sent for pricing. The app prices by
    // thickness bucket/range key and stores exact thickness as a cart property.
    const payload = {
      material: state.material,
      finish: state.finish,
      productType: state.productType,
      hardware: state.productType === "shelf-with-hardware" ? "yes" : "no",
      thickness: state.thickness,
      widthWhole: state.widthWhole,
      widthFraction: state.widthFraction,
      depthWhole: state.depthWhole,
      depthFraction: state.depthFraction,
    };

    return payload;
  };

  const getPayloadDbComparison = (payload) => {
    const width = Number(payload.widthWhole) + Number(payload.widthFraction || 0);
    const depth = Number(payload.depthWhole) + Number(payload.depthFraction || 0);
    const roundedDepth = Number.isFinite(depth) ? Math.ceil(depth) : undefined;
    const depthBucket =
      roundedDepth >= 3 && roundedDepth <= 6
        ? "3-6"
        : roundedDepth >= 7 && roundedDepth <= 12
          ? "6.1-12"
          : roundedDepth >= 13 && roundedDepth <= 16
            ? "12.1-16"
            : roundedDepth >= 17 && roundedDepth <= 20
              ? "16.1-20"
              : roundedDepth >= 21 && roundedDepth <= 24
                ? "20.1-24"
                : roundedDepth >= 25 && roundedDepth <= 28
                  ? "24.1-28"
                  : undefined;

    return {
      material_type: payload.material,
      product_type: payload.productType,
      hardware: payload.hardware,
      thickness: payload.thickness,
      depth: depthBucket,
      width_inches: Number.isFinite(width) ? Math.ceil(width) : undefined,
    };
  };

  const formatMeasurement = (whole, fraction) => {
    const total = Number(whole) + Number(fraction || 0);

    return Number.isFinite(total) ? total.toFixed(4).replace(/\.?0+$/, "") : "";
  };

  const formatThicknessRange = (thickness) =>
    thickness === "2.1-4"
      ? '2.1\u20134"'
      : thickness === "4.1-6"
        ? '4.1\u20136"'
        : thickness;

  const formatExactThickness = (state) => {
    if (!isRangeThickness(state.thickness) || !state.exactThicknessWhole) {
      return "";
    }

    const numerator = getFractionNumerator(state.exactThicknessFraction);

    if (!numerator) {
      return `${state.exactThicknessWhole}"`;
    }

    return `${state.exactThicknessWhole} ${numerator}/16"`;
  };

  const resolveCartVariantNumericId = (variant = {}) => {
    const rawId =
      variant.variantNumericId ||
      (typeof variant.variantId === "string" ? variant.variantId.split("/").pop() : "");
    const isValidNumericId = /^\d+$/.test(String(rawId));

    logInfo("Wood Configurator resolved cart variant ID", {
      variantId: variant.variantId,
      variantNumericId: variant.variantNumericId,
      resolvedVariantNumericId: rawId,
      isValidNumericId,
    });

    if (!rawId || !isValidNumericId || rawId === "0") {
      throw new Error("Cannot find variant");
    }

    return {
      rawId,
    };
  };

  const findProductForm = (block) => {
    const closestForm = block.closest("form");

    if (closestForm?.matches('[action*="/cart/add"]')) {
      return closestForm;
    }

    const productSection = block.closest("section, product-info, .shopify-section");
    const sectionForm = productSection?.querySelector('form[action*="/cart/add"]');

    return sectionForm ?? document.querySelector('form[action*="/cart/add"]');
  };

  const getProductScope = (block) =>
    block.closest("section, product-info, .shopify-section, main") || document;

  const shouldHideNativeElement = (block, element) =>
    element &&
    !element.closest("[data-wood-configurator]") &&
    !element.closest(".wood-configurator") &&
    !element.dataset.woodConfiguratorHidden;

  const hideElement = (element, hiddenElements) => {
    hiddenElements.push({
      element,
      display: element.style.display,
      ariaHidden: element.getAttribute("aria-hidden"),
    });
    element.style.display = "none";
    element.setAttribute("aria-hidden", "true");
    element.dataset.woodConfiguratorHidden = "true";
  };

  const restoreNativeProductControls = (block) => {
    const hiddenElements = nativeHiddenElements.get(block) || [];

    hiddenElements.forEach(({ element, display, ariaHidden }) => {
      element.style.display = display;

      if (ariaHidden === null) {
        element.removeAttribute("aria-hidden");
      } else {
        element.setAttribute("aria-hidden", ariaHidden);
      }

      delete element.dataset.woodConfiguratorHidden;
    });
    nativeHiddenElements.delete(block);
  };

  const hideNativeProductControls = (block) => {
    restoreNativeProductControls(block);

    if (!document.body.contains(block)) {
      return;
    }

    const scope = getProductScope(block);
    const productForm = findProductForm(block);
    const hiddenElements = [];
    const priceSelectors = [
      ".price",
      ".product__price",
      ".product-price",
      ".price-list",
      "[data-price]",
      "[data-product-price]",
      "[id*='price-template']",
    ];
    const productFormSelectors = [
      'form[action*="/cart/add"] button[type="submit"]',
      'form[action*="/cart/add"] input[type="submit"]',
      'form[action*="/cart/add"] .shopify-payment-button',
      'form[action*="/cart/add"] [data-shopify="payment-button"]',
      'form[action*="/cart/add"] shopify-payment-terms',
      'form[action*="/cart/add"] select[name="id"]',
      'form[action*="/cart/add"] input[name="id"]',
      'form[action*="/cart/add"] variant-selects',
      'form[action*="/cart/add"] variant-radios',
      'form[action*="/cart/add"] [data-product-variants]',
      'form[action*="/cart/add"] [data-variant-picker]',
      'form[action*="/cart/add"] [data-option-selector]',
      'form[action*="/cart/add"] .product-form__input',
      'form[action*="/cart/add"] .product-form__variants',
      'form[action*="/cart/add"] .variant-picker',
      'form[action*="/cart/add"] .variant-selects',
      "variant-selects",
      "variant-radios",
      "[data-product-variants]",
      "[data-variant-picker]",
      "[data-option-selector]",
      ".product-form__input",
      ".product-form__variants",
      ".variant-picker",
      ".variant-selects",
    ];

    scope
      .querySelectorAll(priceSelectors.join(","))
      .forEach((element) => {
        if (shouldHideNativeElement(block, element)) {
          hideElement(element, hiddenElements);
        }
      });

    productForm
      ?.querySelectorAll(productFormSelectors.join(","))
      .forEach((element) => {
        if (shouldHideNativeElement(block, element)) {
          hideElement(element, hiddenElements);
        }
      });

    nativeHiddenElements.set(block, hiddenElements);
  };

  const removeManagedInputs = (form) => {
    form
      .querySelectorAll('[data-wood-configurator-property="true"]')
      .forEach((input) => input.remove());
  };

  const appendHiddenInput = (form, name, value) => {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value ?? "";
    input.dataset.woodConfiguratorProperty = "true";
    form.append(input);
  };

  const getCartProperties = (block, result) => {
    const state = getBlockState(block);
    const width = formatMeasurement(state.widthWhole, state.widthFraction);
    const depth = formatMeasurement(state.depthWhole, state.depthFraction);
    const displayPrice = formatPrice(result.price);
    const exactThickness = formatExactThickness(state);
    const properties = {
      Material: state.material,
      Hardware: state.productType === "shelf-with-hardware" ? "Floating Shelf w/ Hardware" : "Slab Shelf NO Hardware",
      Finish: state.finish,
      Thickness: formatThicknessRange(state.thickness),
      Width: `${width} in`,
      "Width Fraction": state.widthFraction || "0",
      Depth: `${depth} in`,
      "Depth Fraction": state.depthFraction || "0",
      "Configured price": displayPrice,
      _price_token: result.priceToken,
      _configured_price_cents: String(result.price.cents),
      _width_pricing_inches: String(result.normalized.widthPricingInches),
      _depth_bucket: result.normalized.depthBucket,
    };

    if (exactThickness) {
      properties["Exact Thickness"] = exactThickness;
    }

    return properties;
  };

  const formatPrice = (price) => {
    const amount = Number(price?.amount);
    const currency = price?.currency || "USD";

    if (!Number.isFinite(amount)) {
      return "";
    }

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
    }).format(amount);
  };

  const formatPriceCents = (cents, currency = "USD") => {
    const amount = Number(cents) / 100;

    if (!Number.isFinite(amount)) {
      return "";
    }

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
    }).format(amount);
  };

  const centsFromAmount = (amount) => Math.round(Number(amount) * 100);

  const clearPreparedCartVariant = (block) => {
    preparedCartVariants.delete(block);
  };

  const clearPricingState = (block) => {
    lastLookupKeys.delete(block);
    latestPriceResults.delete(block);
    clearPreparedCartVariant(block);
  };

  const updateQuantityPriceDisplay = (block) => {
    const result = latestPriceResults.get(block);
    const unitPriceCents = Number(result?.price?.cents);

    if (!result?.priceToken || !Number.isFinite(unitPriceCents)) {
      return false;
    }

    const quantity = getSelectedQuantity(block);
    const displayTotalCents = unitPriceCents * quantity;
    const formattedTotal = formatPriceCents(displayTotalCents, result.price.currency);

    if (!formattedTotal) {
      return false;
    }

    logInfo("Wood Configurator quantity price updated", {
      unitPriceCents,
      quantity,
      displayTotalCents,
    });
    setPriceState(block, "ready", formattedTotal);
    return true;
  };

  const syncCartProperties = (block) => {
    const form = findProductForm(block);
    const result = latestPriceResults.get(block);

    if (!form) {
      return false;
    }

    removeManagedInputs(form);

    if (!result?.priceToken) {
      return false;
    }

    Object.entries(getCartProperties(block, result)).forEach(([name, value]) => {
      if (name === "_price_token") {
        return;
      }

      appendHiddenInput(form, `properties[${name}]`, value);
    });

    return true;
  };

  const getPreparedCartVariant = async (block, result, options = {}) => {
    const endpoint = block.dataset.cartVariantEndpoint?.trim();

    if (!endpoint) {
      throw new Error("Cart variant endpoint is not configured");
    }

    const cartVariantPayload = {
      payload: getLookupPayload(getBlockState(block)),
      priceToken: result.priceToken,
    };
    const cacheKey = JSON.stringify(cartVariantPayload);
    const cachedPrepared = preparedCartVariants.get(block);

    if (!options.forceRefresh && cachedPrepared?.cacheKey === cacheKey) {
      logInfo("Wood Configurator reused prepared cart variant", {
        variantNumericId: cachedPrepared.prepared.variant?.variantNumericId,
        selectedVariantId: cachedPrepared.prepared.variant?.variantId,
        selectedVariantPrice: cachedPrepared.prepared.variant?.selectedVariantPrice,
      });
      return cachedPrepared.prepared;
    }

    logInfo("Wood Configurator cart variant request", {
      endpoint,
      payload: cartVariantPayload.payload,
      hasPriceToken: Boolean(cartVariantPayload.priceToken),
    });

    const fetchPrepared = async (requestEndpoint, requestPayload) => {
      const response = await fetch(requestEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(requestPayload),
      });
      const responseText = await response.text();
      const contentType = response.headers.get("content-type") || "";

      return {
        response,
        responseText,
        contentType,
        endpoint: requestEndpoint,
      };
    };

    const parsePreparedResponse = ({ response, responseText, contentType, endpoint: responseEndpoint }) => {
      let parsed = {};

      try {
        parsed = responseText ? JSON.parse(responseText) : {};
      } catch (error) {
        const isHtml = /html/i.test(contentType) || /^\s*</.test(responseText);

        console.error("Wood Configurator cart variant endpoint returned non-JSON", {
          endpoint: responseEndpoint,
          status: response.status,
          contentType,
          responseText,
          likelyCause: isHtml
            ? "The app proxy returned HTML. The theme will try the pricing endpoint fallback."
            : "The cart setup endpoint returned a non-JSON response body.",
          error,
        });

        return {
          parsed: null,
          nonJson: true,
          isHtml,
        };
      }

      return {
        parsed,
        nonJson: false,
        isHtml: false,
      };
    };

    const primary = await fetchPrepared(endpoint, cartVariantPayload);

    logInfo("Wood Configurator cart variant response", {
      status: primary.response.status,
      ok: primary.response.ok,
      contentType: primary.contentType,
      responseText: primary.responseText,
    });

    let { parsed: prepared, nonJson } = parsePreparedResponse(primary);

    if (nonJson) {
      const fallbackEndpoint = block.dataset.priceEndpoint?.trim();

      if (!fallbackEndpoint) {
        throw new Error(
          "Cart setup endpoint returned HTML and no pricing endpoint fallback is configured.",
        );
      }

      logInfo("Wood Configurator cart variant fallback request", {
        endpoint: fallbackEndpoint,
        payload: cartVariantPayload.payload,
        hasPriceToken: Boolean(cartVariantPayload.priceToken),
      });

      const fallback = await fetchPrepared(fallbackEndpoint, {
        ...cartVariantPayload,
        prepareCartVariant: true,
      });

      logInfo("Wood Configurator cart variant fallback response", {
        status: fallback.response.status,
        ok: fallback.response.ok,
        contentType: fallback.contentType,
        responseText: fallback.responseText,
      });

      const fallbackParse = parsePreparedResponse(fallback);

      if (fallbackParse.nonJson) {
        throw new Error(
          "Cart setup endpoint returned HTML instead of JSON. Check the Shopify app proxy URL for /apps/wood-configurator.",
        );
      }

      prepared = fallbackParse.parsed;
    }

    if (!prepared) {
      throw new Error("Unable to prepare configured cart item");
    }

    logInfo("Wood Configurator cart variant parsed response", {
      status: primary.response.status,
      ok: primary.response.ok,
      prepared,
      variantNumericId: prepared.variant?.variantNumericId,
      selectedVariantId: prepared.variant?.variantId,
      selectedVariantPrice: prepared.variant?.selectedVariantPrice,
      verifiedPriceCents: prepared.price?.cents,
    });

    if (!prepared.ok) {
      throw new Error(prepared.errors?.[0] ?? "Unable to prepare configured cart item");
    }

    const selectedVariantPriceCents = centsFromAmount(prepared.variant?.selectedVariantPrice);
    const verifiedPriceCents = Number(prepared.price?.cents);

    if (
      !Number.isFinite(selectedVariantPriceCents) ||
      !Number.isFinite(verifiedPriceCents) ||
      selectedVariantPriceCents !== verifiedPriceCents
    ) {
      console.error("Wood Configurator exact-price variant mismatch", {
        verifiedPriceCents,
        selectedVariantId: prepared.variant?.variantId,
        selectedVariantPrice: prepared.variant?.selectedVariantPrice,
        selectedVariantPriceCents,
      });
      throw new Error("Unable to prepare the configured price for checkout.");
    }

    preparedCartVariants.set(block, {
      cacheKey,
      prepared,
    });

    logInfo("Wood Configurator prepared cart variant cached", {
      variantNumericId: prepared.variant?.variantNumericId,
      selectedVariantId: prepared.variant?.variantId,
      selectedVariantPrice: prepared.variant?.selectedVariantPrice,
      forceRefresh: Boolean(options.forceRefresh),
    });

    return prepared;
  };

  const isSoldOutCartError = (status, message) =>
    status === 422 || /sold\s*out|not\s+available|inventory/i.test(message || "");

  const getAddedLineVariantId = (line) =>
    String(line?.variant_id || line?.id || "");

  const getAddedLineUnitPriceCents = (line) => {
    const candidates = [
      line?.original_price,
      line?.price,
      line?.final_price,
      line?.discounted_price,
    ];

    for (const candidate of candidates) {
      const cents = Number(candidate);

      if (Number.isFinite(cents)) {
        return cents;
      }
    }

    return undefined;
  };

  const removeCartLineByKey = async (key) => {
    if (!key) {
      return;
    }

    const response = await fetch("/cart/change.js", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        id: key,
        quantity: 0,
      }),
    });

    logInfo("Wood Configurator removed mismatched cart line", {
      key,
      status: response.status,
      ok: response.ok,
    });
  };

  const postCartAdd = async (block, form, result, prepared) => {
    const variantId = resolveCartVariantNumericId(prepared.variant);
    setPriceState(block, "loading", "Adding configured item to cart...");

    const formQuantity = form ? Number(new FormData(form).get("quantity") || 1) : 1;
    const quantity = block.querySelector("[data-quantity-input]")
      ? getSelectedQuantity(block)
      : Math.max(1, Math.floor(formQuantity || 1));
    const cartPayload = {
      id: variantId.rawId,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
      properties: getCartProperties(block, {
        ...result,
        price: prepared.price,
        normalized: prepared.normalized,
      }),
    };

    logInfo("Wood Configurator sending /cart/add.js payload", cartPayload);
    logInfo("Wood Configurator /cart/add.js request", {
      variantNumericId: variantId.rawId,
      cartAddPayloadId: cartPayload.id,
      quantity: cartPayload.quantity,
      selectedVariantId: prepared.variant?.variantId,
      selectedVariantPrice: prepared.variant?.selectedVariantPrice,
      verifiedPriceCents: prepared.price?.cents,
      payload: cartPayload,
    });

    const cartResponse = await fetch("/cart/add.js", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(cartPayload),
    });
    const cartResponseText = await cartResponse.text();

    logInfo("/cart/add.js response status", {
      status: cartResponse.status,
      ok: cartResponse.ok,
    });
    logInfo("/cart/add.js response body", cartResponseText);
    logInfo("Wood Configurator /cart/add.js response", {
      status: cartResponse.status,
      ok: cartResponse.ok,
      cartAddVariantId: cartPayload.id,
      body: cartResponseText,
    });

    if (!cartResponse.ok) {
      let cartError = "Shopify could not add the configured item to cart";

      try {
        const parsed = cartResponseText ? JSON.parse(cartResponseText) : {};
        cartError = parsed.description || parsed.message || cartError;
      } catch (error) {
        console.error("Wood Configurator cart add response was not JSON", error);
      }

      const error = new Error(cartError);
      error.status = cartResponse.status;
      error.cartAddVariantId = cartPayload.id;
      throw error;
    }

    let addedLine = {};

    try {
      addedLine = cartResponseText ? JSON.parse(cartResponseText) : {};
    } catch (error) {
      console.error("Wood Configurator successful cart add response was not JSON", error);
      throw new Error("Unable to verify configured cart item price after add.");
    }

    const addedVariantId = getAddedLineVariantId(addedLine);
    const addedUnitPriceCents = getAddedLineUnitPriceCents(addedLine);
    const verifiedPriceCents = Number(prepared.price?.cents);

    logInfo("Wood Configurator /cart/add.js verification", {
      expectedVariantId: variantId.rawId,
      addedVariantId,
      verifiedPriceCents,
      addedUnitPriceCents,
      addedLineKey: addedLine.key,
    });

    if (
      addedVariantId !== variantId.rawId ||
      !Number.isFinite(addedUnitPriceCents) ||
      !Number.isFinite(verifiedPriceCents) ||
      addedUnitPriceCents !== verifiedPriceCents
    ) {
      console.error("Wood Configurator cart add returned mismatched line item", {
        expectedVariantId: variantId.rawId,
        addedVariantId,
        verifiedPriceCents,
        addedUnitPriceCents,
        addedLine,
      });

      await removeCartLineByKey(addedLine.key);
      throw new Error("Configured item was not added with the verified price.");
    }

    return true;
  };

  const addConfiguredVariantToCart = async (block, form) => {
    const result = latestPriceResults.get(block);

    if (!result?.priceToken) {
      throw new Error("Wait for a valid configured price before adding to cart");
    }

    let prepared = await getPreparedCartVariant(block, result);

    try {
      return await postCartAdd(block, form, result, prepared);
    } catch (error) {
      if (!isSoldOutCartError(error.status, error.message)) {
        throw error;
      }

      console.warn("Wood Configurator cart add failed with stale or blocked variant; refreshing", {
        status: error.status,
        message: error.message,
        cartAddVariantId: error.cartAddVariantId,
      });
      clearPreparedCartVariant(block);
      prepared = await getPreparedCartVariant(block, result, { forceRefresh: true });

      return postCartAdd(block, form, result, prepared);
    }
  };

  const clearLookupTimer = (block) => {
    const timer = lookupTimers.get(block);

    if (timer) {
      window.clearTimeout(timer);
      lookupTimers.delete(block);
    }
  };

  const abortLookup = (block) => {
    const controller = lookupControllers.get(block);

    if (controller) {
      controller.abort();
      lookupControllers.delete(block);
    }
  };

  const fetchPrice = async (block, payload) => {
    const endpoint = block.dataset.priceEndpoint?.trim();

    if (!endpoint) {
      setPriceState(block, "error", "Pricing endpoint is not configured");
      return;
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FETCH_TIMEOUT_MS);

    lookupControllers.set(block, controller);
    setPriceState(block, "loading", "Calculating...");

    try {
      logInfo("Wood Configurator pricing request", {
        endpoint,
        payload,
        dbComparison: getPayloadDbComparison(payload),
      });

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const responseText = await response.text();
      const contentType = response.headers.get("content-type") || "";
      let result = {};

      const responseDiagnostics = {
        status: response.status,
        ok: response.ok,
        contentType,
        endpoint,
        responseText,
      };

      logInfo("Wood Configurator pricing response", responseDiagnostics);

      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch (error) {
        const isHtml = /html/i.test(contentType) || /^\s*</.test(responseText);
        console.error("Wood Configurator pricing API returned non-JSON", {
          ...responseDiagnostics,
          endpoint,
          payload,
          likelyCause: isHtml
            ? "The app proxy returned HTML. Check Shopify app proxy URL, app URL, auth, and route mapping for /apps/wood-configurator."
            : "The pricing endpoint returned a non-JSON response body.",
          error,
        });
        clearPricingState(block);
        syncAddButton(block);
        setPriceState(
          block,
          "error",
          isHtml
            ? "Pricing endpoint returned HTML. Check app proxy configuration."
            : "Pricing response was not valid JSON",
        );
        return;
      }

      if (!response.ok || !result.ok) {
        console.error("Wood Configurator pricing API error", {
          status: response.status,
          endpoint,
          payload,
          result,
        });
        clearPricingState(block);
        syncAddButton(block);
        setPriceState(
          block,
          "error",
          result.error || result.errors?.[0] || "Unable to find a price",
        );
        return;
      }

      const formattedPrice = formatPrice(result.price);

      if (!formattedPrice) {
        console.error("Wood Configurator pricing API returned an incomplete price", {
          endpoint,
          payload,
          result,
        });
        clearPricingState(block);
        syncAddButton(block);
        setPriceState(block, "error", "Pricing response was incomplete");
        return;
      }

      latestPriceResults.set(block, result);
      syncCartProperties(block);
      syncAddButton(block);
      logInfo("Wood Configurator pricing metadata", {
        normalized: result.normalized,
      });
      updateQuantityPriceDisplay(block) || setPriceState(block, "ready", formattedPrice);
    } catch (error) {
      if (error.name === "AbortError") {
        if (timedOut) {
          console.error("Wood Configurator pricing request timed out", {
            endpoint,
            payload,
            timeoutMs: FETCH_TIMEOUT_MS,
          });
          clearPricingState(block);
          syncAddButton(block);
          setPriceState(block, "error", "Pricing request timed out. Try again.");
        }
        return;
      }

      console.error("Wood Configurator pricing request failed", {
        endpoint,
        payload,
        error,
      });
      clearPricingState(block);
      syncAddButton(block);
      setPriceState(block, "error", "Unable to check price right now");
    } finally {
      window.clearTimeout(timeout);

      if (lookupControllers.get(block) === controller) {
        lookupControllers.delete(block);
      }
    }
  };

  const schedulePriceLookup = (block) => {
    const state = getBlockState(block);
    const payload = getLookupPayload(state);

    logInfo("Wood Configurator normalized payload before validation", payload);

    const validation = rules.validate(state);
    const lookupKey = JSON.stringify(payload);

    if (!isSelectionReady(state, validation)) {
      const missingFields = getMissingRequiredFields(state, validation);

      logInfo("Wood Configurator missing required fields", {
        missingFields,
        state,
        validation,
      });
      clearPricingState(block);
      syncAddButton(block);
      clearLookupTimer(block);
      abortLookup(block);
      setPriceState(block, validation.errors.length ? "error" : "idle", validation.errors[0] ?? "Complete selections to continue");
      return;
    }

    if (!isPilotMaterialAvailable(state.material)) {
      logInfo("Wood Configurator pilot material unavailable", {
        material: state.material,
        availableMaterials: rules.pilotAvailableMaterials,
      });
      clearPricingState(block);
      syncAddButton(block);
      clearLookupTimer(block);
      abortLookup(block);
      syncCartProperties(block);
      setPriceState(block, "error", PILOT_UNAVAILABLE_MESSAGE);
      return;
    }

    if (lastLookupKeys.get(block) === lookupKey) {
      return;
    }

    clearLookupTimer(block);
    latestPriceResults.delete(block);
    clearPreparedCartVariant(block);
    syncAddButton(block);
    abortLookup(block);
    lastLookupKeys.set(block, lookupKey);
    logInfo("Pricing refresh triggered", {
      endpoint: block.dataset.priceEndpoint?.trim() || "",
      payload,
    });
    lookupTimers.set(
      block,
      window.setTimeout(() => {
        lookupTimers.delete(block);
        fetchPrice(block, payload);
      }, LOOKUP_DELAY_MS),
    );
  };

  const syncStatus = (block) => {
    const state = getBlockState(block);
    const validation = rules.validate(state);
    const isReady = isSelectionReady(state, validation);

    if (!isReady) {
      setPriceState(block, validation.errors.length ? "error" : "idle", validation.errors[0] ?? "Complete selections to continue");
    }
  };

  const syncValidationMessages = (block) => {
    const validationContainer = block.querySelector("[data-validation]");
    const validation = rules.validate(getBlockState(block));

    if (!validationContainer) {
      return;
    }

    validationContainer.replaceChildren();
    setHidden(validationContainer, validation.errors.length === 0);

    validation.errors.forEach((error) => {
      const message = document.createElement("p");
      message.textContent = error;
      validationContainer.append(message);
    });
  };

  const syncBlock = (block) => {
    const finish = getInput(block, "finish");
    const productType = getInput(block, "productType");
    const thickness = getInput(block, "thickness");
    const exactThicknessWhole = getInput(block, "exactThicknessWhole");
    const exactThicknessFraction = getInput(block, "exactThicknessFraction");
    const widthWhole = getInput(block, "widthWhole");
    const widthFraction = getInput(block, "widthFraction");
    const depthWhole = getInput(block, "depthWhole");
    const depthFraction = getInput(block, "depthFraction");
    const dimensions = block.querySelector("[data-dimensions]");

    markPilotMaterialOptions(block);
    markPilotThicknessOptions(block);

    let state = getBlockState(block);

    setOptionsEnabled(finish, (value) => rules.getAllowedFinishes(state.material).includes(value));
    ensureSelectedOptionIsAllowed(finish);
    state = getBlockState(block);

    setOptionsEnabled(productType, (value) => Boolean(rules.getProductRules(value)));
    ensureSelectedOptionIsAllowed(productType);
    state = getBlockState(block);

    setOptionsEnabled(thickness, (value) => rules.getAllowedThicknesses(state.productType).includes(value));
    ensureSelectedOptionIsAllowed(thickness, { preserveDisabledSelection: true });
    state = getBlockState(block);

    const productRules = rules.getProductRules(state.productType);

    setOptionsEnabled(widthWhole, (value) => {
      const widthRules = productRules?.width;
      const width = Number(value);
      return Boolean(widthRules) && width >= widthRules.min && width <= widthRules.max;
    });
    ensureSelectedOptionIsAllowed(widthWhole);

    setOptionsEnabled(depthWhole, (value) => {
      const depthRules = productRules?.depth;
      const depth = Number(value);
      return Boolean(depthRules) && depth >= depthRules.min && depth <= depthRules.max;
    });
    ensureSelectedOptionIsAllowed(depthWhole);
    state = getBlockState(block);

    const hasMaterial = Boolean(state.material);
    const hasProductType = Boolean(state.productType);
    const hasThickness = Boolean(state.thickness);
    const hasWidth = Boolean(state.widthWhole);
    const hasDepth = Boolean(state.depthWhole);
    const hasDimensions = hasWidth && hasDepth;

    setEnabled(productType, hasMaterial);
    setEnabled(thickness, hasMaterial && hasProductType);
    setEnabled(finish, hasMaterial && hasProductType && hasThickness && hasDimensions);
    syncChoiceControls(block, "finish");
    syncChoiceControls(block, "productType");
    setExactThicknessOptions(block, state.thickness);

    setHidden(dimensions, false);
    setEnabled(widthWhole, hasThickness);
    setEnabled(widthFraction, hasThickness && hasWidth);
    setEnabled(depthWhole, hasThickness);
    setEnabled(depthFraction, hasThickness && hasDepth);

    setFractionOptions(widthFraction, widthWhole?.value, productRules?.width);
    setFractionOptions(depthFraction, depthWhole?.value, productRules?.depth);

    if (!hasMaterial && finish) {
      finish.value = "";
    }

    if (!hasMaterial && productType) {
      productType.value = "";
    }

    if ((!hasMaterial || !hasProductType) && thickness) {
      thickness.value = "";
    }

    if ((!hasMaterial || !hasProductType || !hasThickness || !hasDimensions) && finish) {
      finish.value = "";
    }

    if (!hasThickness) {
      [exactThicknessWhole, widthWhole, depthWhole].forEach((input) => {
        if (input) {
          input.value = "";
        }
      });

      [exactThicknessFraction, widthFraction, depthFraction].forEach((input) => {
        if (input) {
          input.value = "0";
        }
      });
    }

    syncChoiceControls(block, "finish");
    syncChoiceControls(block, "productType");
    syncCartProperties(block);
    syncStatus(block);
    syncValidationMessages(block);
    schedulePriceLookup(block);
  };

  const bindCartSubmit = (block) => {
    const form = findProductForm(block);

    if (!form || form.dataset.woodConfiguratorBound === "true") {
      return;
    }

    form.dataset.woodConfiguratorBound = "true";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const attemptId = beginCartAddAttempt(block);

      try {
        if (!syncCartProperties(block)) {
          throw new Error(
            isPilotMaterialAvailable(getBlockState(block).material)
              ? "Wait for a valid configured price before adding to cart"
              : PILOT_UNAVAILABLE_MESSAGE,
          );
        }

        setPriceState(block, "loading", "Preparing checkout price...");
        await addConfiguredVariantToCart(block, form);
        if (isCurrentCartAddAttempt(block, attemptId)) {
          window.location.href = "/cart";
        }
      } catch (error) {
        if (isCurrentCartAddAttempt(block, attemptId)) {
          setPriceState(block, "error", error.message || "Unable to add configured item to cart");
        }
      }
    });
  };

  const bindConfiguratorAddButton = (block) => {
    const button = getAddButton(block);

    if (!button || button.dataset.woodConfiguratorBound === "true") {
      return;
    }

    button.dataset.woodConfiguratorBound = "true";
    button.addEventListener("click", async () => {
      const form = findProductForm(block);
      const attemptId = beginCartAddAttempt(block);

      try {
        if (!latestPriceResults.get(block)?.priceToken) {
          throw new Error(
            isPilotMaterialAvailable(getBlockState(block).material)
              ? "Wait for a valid configured price before adding to cart"
              : PILOT_UNAVAILABLE_MESSAGE,
          );
        }

        syncAddButton(block, { loading: true });
        setPriceState(block, "loading", "Preparing checkout price...");
        await addConfiguredVariantToCart(block, form);
        if (isCurrentCartAddAttempt(block, attemptId)) {
          window.location.href = "/cart";
        }
      } catch (error) {
        if (isCurrentCartAddAttempt(block, attemptId)) {
          syncAddButton(block);
          setPriceState(block, "error", error.message || "Unable to add configured item to cart");
        }
      }
    });
  };

  const bindPricingInputs = (block) => {
    const missingInputs = REQUIRED_PRICING_INPUTS.filter((name) => !getInput(block, name));

    if (missingInputs.length) {
      throw new Error(`Configurator inputs missing: ${missingInputs.join(", ")}`);
    }

    PRICING_INPUTS.forEach((name) => {
      const input = getInput(block, name);

      if (!input) {
        return;
      }

      input.addEventListener("change", () => {
        clearPreparedCartVariant(block);
        syncBlock(block);
      });
      input.addEventListener("input", () => {
        clearPreparedCartVariant(block);
        syncBlock(block);
      });
      logInfo("Configurator field bound", {
        field: name,
      });
    });

    ["finish", "productType"].forEach((name) => {
      getChoiceInputs(block, name).forEach((choice) => {
        choice.addEventListener("change", () => {
          const select = getInput(block, name);

          if (!select || choice.disabled || !choice.checked) {
            return;
          }

          select.value = choice.value;
          clearPreparedCartVariant(block);
          syncBlock(block);
        });
        logInfo("Configurator field bound", {
          field: name,
          control: "choice",
          value: choice.value,
        });
      });
    });
  };

  const bindQuantityControl = (block) => {
    const input = block.querySelector("[data-quantity-input]");

    if (!input || input.dataset.woodConfiguratorBound === "true") {
      return;
    }

    input.dataset.woodConfiguratorBound = "true";
    logInfo("Configurator field bound", {
      field: "quantity",
    });
    const normalizeQuantity = () => {
      getSelectedQuantity(block);
      updateQuantityPriceDisplay(block);
    };

    input.addEventListener("change", normalizeQuantity);
    input.addEventListener("input", normalizeQuantity);

    block.querySelectorAll("[data-quantity-step]").forEach((button) => {
      button.addEventListener("click", () => {
        const step = Number(button.dataset.quantityStep) || 0;
        const currentQuantity = getSelectedQuantity(block);
        input.value = String(Math.max(1, currentQuantity + step));
        updateQuantityPriceDisplay(block);
      });
      logInfo("Configurator field bound", {
        field: "quantity",
        control: "step",
        step: button.dataset.quantityStep,
      });
    });
  };

  const initBlock = (block) => {
    if (block.dataset.productHandle === DEDICATED_CONFIGURATOR_PRODUCT_HANDLE) {
      block.remove();
      return false;
    }

    if (block.dataset.woodConfiguratorBound === "true") {
      hideNativeProductControls(block);
      syncAddButton(block);
      syncBlock(block);
      return true;
    }

    if (!block.dataset.priceEndpoint?.trim()) {
      throw new Error("Pricing endpoint is not configured");
    }

    hideNativeProductControls(block);
    bindPricingInputs(block);
    bindQuantityControl(block);
    bindCartSubmit(block);
    bindConfiguratorAddButton(block);
    block.dataset.ready = "true";
    block.dataset.woodConfiguratorBound = "true";
    syncAddButton(block);
    syncBlock(block);
    return true;
  };

  const initWoodConfigurators = (root = document) => {
    const blocks = getBlocks(root);

    if (!blocks.length) {
      return;
    }

    rules = window.WoodConfiguratorRules;

    if (!rules) {
      blocks.forEach((block) => {
        showInitError(block, "Wood Configurator rules failed to load");
      });
      return;
    }

    let initializedCount = 0;

    blocks.forEach((block) => {
      try {
        if (initBlock(block)) {
          initializedCount += 1;
        }
      } catch (error) {
        showInitError(block, "Wood Configurator initialization failed", error);
      }
    });

    if (initializedCount > 0) {
      logInfo("Wood Configurator initialized", {
        blockCount: initializedCount,
      });
    }

    window.dispatchEvent(
      new CustomEvent("wood-configurator:ready", {
        detail: {
          blockCount: initializedCount,
          embedEnabled: Boolean(window.WoodConfiguratorAppEmbed?.enabled),
        },
      }),
    );
  };

  initWoodConfigurators(document);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initWoodConfigurators(document), {
      once: true,
    });
  } else {
    window.setTimeout(() => initWoodConfigurators(document), 0);
  }

  document.addEventListener("shopify:section:load", (event) => {
    initWoodConfigurators(event.target);
  });

  document.addEventListener("shopify:section:unload", (event) => {
    getBlocks(event.target).forEach((block) => restoreNativeProductControls(block));
  });

  document.addEventListener("shopify:block:select", (event) => {
    initWoodConfigurators(event.target);
  });
})();
