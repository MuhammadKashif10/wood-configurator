import { ensureExactPriceVariant } from "../pricing/configurator-product.server.js";
import { lookupConfiguratorPrice } from "../pricing/pricing.server.js";
import { verifyPriceToken } from "../pricing/price-token.server.js";
import { configuratorDebug } from "../logging.server.js";

const isValidPrice = (price) =>
  Number.isInteger(Number(price?.cents)) &&
  Number(price.cents) > 0 &&
  /^[A-Z]{3}$/.test(String(price.currency || "")) &&
  Number.isFinite(Number(price.amount)) &&
  Number(price.amount) > 0;

export const prepareConfiguratorCartLine = async ({ admin, payload, priceToken }) => {
  configuratorDebug("Configurator cart line preparation start", {
    payload,
    hasPriceToken: Boolean(priceToken),
  });

  const tokenResult = verifyPriceToken(priceToken);

  if (!tokenResult.ok) {
    configuratorDebug("Configurator cart line token verification failed", {
      error: tokenResult.error,
    });

    return {
      ok: false,
      status: 422,
      errors: [tokenResult.error],
    };
  }

  if (!isValidPrice(tokenResult.payload.price)) {
    configuratorDebug("Configurator cart line token price invalid", {
      tokenPrice: tokenResult.payload.price,
    });

    return {
      ok: false,
      status: 422,
      errors: ["Configured price token is missing a valid positive price."],
    };
  }

  configuratorDebug("Configurator cart line token price verified", {
    tokenPriceCents: tokenResult.payload.price.cents,
    tokenPriceAmount: tokenResult.payload.price.amount,
    tokenCurrency: tokenResult.payload.price.currency,
  });

  const priceResult = await lookupConfiguratorPrice(payload);

  if (!priceResult.ok) {
    configuratorDebug("Configurator cart line price lookup failed", priceResult);

    return priceResult;
  }

  if (!isValidPrice(priceResult.price)) {
    configuratorDebug("Configurator cart line lookup price invalid", {
      lookupPrice: priceResult.price,
    });

    return {
      ok: false,
      status: 422,
      errors: ["Configured price lookup returned an invalid positive price."],
    };
  }

  if (Number(priceResult.price.cents) !== Number(tokenResult.payload.price?.cents)) {
    configuratorDebug("Configurator cart line price token mismatch", {
      lookupCents: priceResult.price.cents,
      tokenCents: tokenResult.payload.price?.cents,
    });

    return {
      ok: false,
      status: 409,
      errors: ["Configured price changed. Refresh the price and try again."],
    };
  }

  configuratorDebug("Configurator cart line verified price", {
    verifiedPriceCents: priceResult.price.cents,
    verifiedPriceAmount: priceResult.price.amount,
    currency: priceResult.price.currency,
  });

  const variant = await ensureExactPriceVariant({
    admin,
    price: priceResult.price,
  });

  if (Number(variant.selectedVariantPriceCents) !== Number(priceResult.price.cents)) {
    configuratorDebug("Configurator cart line variant price mismatch", {
      verifiedPriceCents: priceResult.price.cents,
      selectedVariantId: variant.variantId,
      selectedVariantNumericId: variant.variantNumericId,
      selectedVariantPrice: variant.selectedVariantPrice,
      selectedVariantPriceCents: variant.selectedVariantPriceCents,
    });

    return {
      ok: false,
      status: 409,
      errors: ["Configured Shopify variant price did not match the verified price."],
    };
  }

  configuratorDebug("Configurator cart line prepared variant", {
    verifiedPriceCents: priceResult.price.cents,
    variantSource: variant.variantSource,
    selectedVariantId: variant.variantId,
    selectedVariantNumericId: variant.variantNumericId,
    selectedVariantPrice: variant.selectedVariantPrice,
    cartAddVariantId: variant.variantNumericId,
  });

  return {
    ok: true,
    status: 200,
    price: priceResult.price,
    normalized: priceResult.normalized,
    variant,
  };
};
