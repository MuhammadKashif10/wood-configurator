import { prepareConfiguratorCartLine } from "../configurator/cart/cart-line.server.js";
import { configuratorDebug, configuratorError } from "../configurator/logging.server.js";
import { authenticate } from "../shopify.server";

const json = (body, init = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(init.headers ?? {}),
    },
  });

const readJsonBody = async (request) => {
  const contentType = request.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    throw json({ ok: false, errors: ["Unsupported Media Type."] }, { status: 415 });
  }

  try {
    return await request.json();
  } catch (error) {
    configuratorError("Configurator cart variant JSON parse failed", error);
    throw json({ ok: false, errors: ["Request body was not valid JSON."] }, { status: 400 });
  }
};

export const action = async ({ request }) => {
  configuratorDebug("Configurator cart variant route hit", {
    method: request.method,
    url: request.url.replace(/([?&](?:hmac|signature)=)[^&]+/g, "$1[redacted]"),
    contentType: request.headers.get("content-type"),
  });

  if (request.method !== "POST") {
    return json({ ok: false, errors: ["Method not allowed."] }, { status: 405 });
  }

  try {
    const { admin } = await authenticate.public.appProxy(request);
    const body = await readJsonBody(request);

    configuratorDebug("Configurator cart variant request payload", {
      payload: body.payload,
      hasPriceToken: Boolean(body.priceToken),
    });

    const result = await prepareConfiguratorCartLine({
      admin,
      payload: body.payload,
      priceToken: body.priceToken,
    });

    configuratorDebug("Configurator cart variant response", {
      ok: result.ok,
      status: result.status,
      errors: result.errors,
      verifiedPriceCents: result.price?.cents,
      variantSource: result.variant?.variantSource,
      selectedVariantId: result.variant?.variantId,
      selectedVariantNumericId: result.variant?.variantNumericId,
      selectedVariantPrice: result.variant?.selectedVariantPrice,
    });

    return json(result, { status: result.status });
  } catch (error) {
    if (error instanceof Response) {
      configuratorDebug("Configurator cart variant route response error", {
        status: error.status,
        statusText: error.statusText,
      });

      return json(
        {
          ok: false,
          error:
            error.status === 401 || error.status === 403
              ? "Shopify app proxy authentication failed for the cart variant endpoint."
              : error.statusText || "Cart variant endpoint request failed.",
          errors: [
            error.status === 401 || error.status === 403
              ? "Shopify app proxy authentication failed for the cart variant endpoint."
              : error.statusText || "Cart variant endpoint request failed.",
          ],
        },
        { status: error.status || 500 },
      );
    }

    const message =
      error instanceof Error
        ? error.message
        : "Unable to prepare configured cart item right now.";

    configuratorError("Configurator cart variant preparation failed", {
      message,
      stack: error instanceof Error ? error.stack : undefined,
    });

    return json(
      {
        ok: false,
        error: message || "Unable to prepare configured cart item right now.",
        errors: [message || "Unable to prepare configured cart item right now."],
      },
      { status: 500 },
    );
  }
};

export const loader = async () =>
  json({ ok: false, errors: ["Method not allowed."] }, { status: 405 });
