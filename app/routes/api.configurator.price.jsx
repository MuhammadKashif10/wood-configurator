import { lookupConfiguratorPrice } from "../configurator/pricing/pricing.server.js";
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
    throw json(
      { ok: false, error: "Unsupported Media Type.", errors: ["Unsupported Media Type."] },
      { status: 415 },
    );
  }

  try {
    return await request.json();
  } catch (error) {
    configuratorError("Configurator price JSON parse failed", error);
    throw json(
      { ok: false, error: "Request body was not valid JSON.", errors: ["Request body was not valid JSON."] },
      { status: 400 },
    );
  }
};

const getRequestDiagnostics = (request) => {
  const url = new URL(request.url);
  const query = Object.fromEntries(
    Array.from(url.searchParams.entries()).map(([key, value]) => [
      key,
      ["hmac", "signature"].includes(key) ? "[redacted]" : value,
    ]),
  );

  return {
    method: request.method,
    url: request.url.replace(/([?&](?:hmac|signature)=)[^&]+/g, "$1[redacted]"),
    pathname: url.pathname,
    query,
    headers: {
      "content-type": request.headers.get("content-type"),
      accept: request.headers.get("accept"),
      host: request.headers.get("host"),
      referer: request.headers.get("referer"),
      origin: request.headers.get("origin"),
      "x-forwarded-host": request.headers.get("x-forwarded-host"),
      "x-forwarded-proto": request.headers.get("x-forwarded-proto"),
    },
  };
};

export const action = async ({ request }) => {
  configuratorDebug("Configurator price route entry hit", getRequestDiagnostics(request));

  if (request.method !== "POST") {
    configuratorDebug("Configurator price route rejected method", {
      method: request.method,
    });
    return json({ ok: false, errors: ["Method not allowed."] }, { status: 405 });
  }

  try {
    configuratorDebug("Configurator price app proxy auth start");
    const { admin } = await authenticate.public.appProxy(request);
    configuratorDebug("Configurator price app proxy auth success");

    const payload = await readJsonBody(request);
    configuratorDebug("Configurator price parsed request body", payload);

    if (payload?.prepareCartVariant === true) {
      configuratorDebug("Configurator price route handling cart variant fallback", {
        hasPayload: Boolean(payload.payload),
        hasPriceToken: Boolean(payload.priceToken),
      });

      const result = await prepareConfiguratorCartLine({
        admin,
        payload: payload.payload,
        priceToken: payload.priceToken,
      });

      return json(result, { status: result.status });
    }

    const result = await lookupConfiguratorPrice(payload);
    configuratorDebug("Configurator price route response", {
      ok: result.ok,
      status: result.status,
      errors: result.errors,
      priceCents: result.price?.cents,
      normalized: result.normalized,
    });

    return json(result, { status: result.status });
  } catch (error) {
    if (error instanceof Response) {
      configuratorDebug("Configurator price route response error", {
        status: error.status,
        statusText: error.statusText,
      });

      return json(
        {
          ok: false,
          error:
            error.status === 401 || error.status === 403
              ? "Shopify app proxy authentication failed for the pricing endpoint."
              : error.statusText || "Pricing endpoint request failed.",
          errors: [
            error.status === 401 || error.status === 403
              ? "Shopify app proxy authentication failed for the pricing endpoint."
              : error.statusText || "Pricing endpoint request failed.",
          ],
        },
        { status: error.status || 500 },
      );
    }

    configuratorError("Configurator price lookup failed", error);
    const message =
      error instanceof Error
        ? error.message
        : "Unable to look up price right now.";

    return json(
      { ok: false, error: message, errors: [message] },
      { status: 500 },
    );
  }
};

export const loader = async () =>
  json({ ok: false, errors: ["Method not allowed."] }, { status: 405 });
