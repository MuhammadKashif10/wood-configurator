import crypto from "node:crypto";

const TOKEN_TTL_SECONDS = 15 * 60;

const base64UrlEncode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const base64UrlDecode = (value) =>
  JSON.parse(Buffer.from(value, "base64url").toString("utf8"));

const sign = (payload) =>
  crypto
    .createHmac("sha256", process.env.SHOPIFY_API_SECRET || "")
    .update(payload)
    .digest("base64url");

export const createPriceToken = ({ price, normalized }) => {
  if (!process.env.SHOPIFY_API_SECRET) {
    throw new Error("SHOPIFY_API_SECRET is required to sign configurator price tokens.");
  }

  const payload = base64UrlEncode({
    price,
    normalized,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  });

  return `${payload}.${sign(payload)}`;
};

export const verifyPriceToken = (token) => {
  if (!process.env.SHOPIFY_API_SECRET) {
    throw new Error("SHOPIFY_API_SECRET is required to verify configurator price tokens.");
  }

  const [payload, signature] = String(token || "").split(".");

  if (!payload || !signature) {
    return { ok: false, error: "Price token is missing or malformed." };
  }

  const expectedSignature = sign(payload);
  const signatureBuffer = Buffer.from(signature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    signatureBuffer.length !== expectedSignatureBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedSignatureBuffer)
  ) {
    return { ok: false, error: "Price token signature is invalid." };
  }

  const decoded = base64UrlDecode(payload);

  if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, error: "Price token has expired." };
  }

  return { ok: true, payload: decoded };
};
