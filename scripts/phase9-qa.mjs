import assert from "node:assert/strict";

import {
  parsePricingCsv,
  validatePricingCsv,
} from "../app/configurator/admin/csv-pricing-import.server.js";
import { prepareConfiguratorCartLine } from "../app/configurator/cart/cart-line.server.js";
import {
  createPriceToken,
  verifyPriceToken,
} from "../app/configurator/pricing/price-token.server.js";
import { getConfiguratorPriceLookupParameters } from "../app/configurator/pricing/pricing.server.js";
import { validateConfiguratorSelection } from "../app/configurator/validation/configurator-rules.server.js";

const validSlab = {
  material: "material-type-10",
  finish: "unfinished",
  productType: "slab",
  thickness: "1.75",
  widthWhole: 9,
  widthFraction: 0.9375,
  depthWhole: 6,
  depthFraction: 0.0625,
};

const validShelf = {
  material: "material-type-10",
  finish: "unfinished",
  productType: "shelf-with-hardware",
  thickness: "2",
  widthWhole: 72,
  widthFraction: 0,
  depthWhole: 16,
  depthFraction: 0,
};

const slabValidation = validateConfiguratorSelection(validSlab);
assert.equal(slabValidation.isValid, true, slabValidation.errors.join("; "));
assert.equal(slabValidation.normalized.widthPricingInches, 10);
assert.equal(slabValidation.normalized.depthBucket, "6.1-12");

const shelfValidation = validateConfiguratorSelection(validShelf);
assert.equal(shelfValidation.isValid, true, shelfValidation.errors.join("; "));
assert.equal(shelfValidation.normalized.widthPricingInches, 72);
assert.equal(shelfValidation.normalized.depthBucket, "12.1-16");

const invalidFinish = validateConfiguratorSelection({
  ...validShelf,
  finish: "espresso",
});
assert.equal(invalidFinish.isValid, false);
assert.match(invalidFinish.errors.join(" "), /finish/i);

const invalidShelfWidth = validateConfiguratorSelection({
  ...validShelf,
  widthFraction: 0.0625,
});
assert.equal(invalidShelfWidth.isValid, false);
assert.match(invalidShelfWidth.errors.join(" "), /Width/);

const validRangeThickness = validateConfiguratorSelection({
  ...validSlab,
  thickness: "2.1-4",
  widthFraction: 0,
  depthWhole: 3,
  depthFraction: 0,
});
assert.equal(validRangeThickness.isValid, true, validRangeThickness.errors.join("; "));
assert.equal(validRangeThickness.normalized.thicknessKey, "2.1-4");
assert.deepEqual(
  getConfiguratorPriceLookupParameters(
    {
      ...validSlab,
      thickness: "2.1-4",
      widthFraction: 0,
      depthWhole: 3,
      depthFraction: 0,
      hardware: "no",
    },
    validRangeThickness.normalized,
  ),
  {
    materialType: "material-type-10",
    productType: "slab",
    hardware: "no",
    thicknessKey: "2.1-4",
    widthPricingInches: 9,
    depthBucket: "3-6",
  },
);

assert.deepEqual(
  getConfiguratorPriceLookupParameters(validShelf, shelfValidation.normalized),
  {
    materialType: "material-type-10",
    productType: "shelf-with-hardware",
    hardware: "yes",
    thicknessKey: "2",
    widthPricingInches: 72,
    depthBucket: "12.1-16",
  },
);

const validCsvContent = `material_type,product_type,hardware,thickness_key,depth_bucket,width_inches,price_cents,currency,active
material-type-10,slab,no,1.75,6.1-12,10,12900,USD,1
material-type-10,shelf-with-hardware,yes,2,12.1-16,72,24900,USD,1`;
const validCsv = validatePricingCsv(validCsvContent);
assert.equal(validCsv.ok, true, validCsv.errors.join("; "));
assert.equal(validCsv.validCount, 2);
assert.equal(parsePricingCsv(validCsvContent).records[1].hardware, "yes");

const duplicateCsv = validatePricingCsv(`${validCsvContent}
material-type-10,slab,no,1.75,6.1-12,10,13900,USD,1`);
assert.equal(duplicateCsv.ok, false);
assert.match(duplicateCsv.errors.join(" "), /duplicate/i);

const staleProductTypeCsv = validatePricingCsv(`material_type,product_type,hardware,thickness_key,depth_bucket,width_inches,price_cents,currency,active
material-type-10,shelf,yes,2,12.1-16,72,24900,USD,1`);
assert.equal(staleProductTypeCsv.ok, false);
assert.match(staleProductTypeCsv.errors.join(" "), /product type/i);

process.env.SHOPIFY_API_SECRET = "phase9-test-secret";
const token = createPriceToken({
  price: { cents: 12900, amount: "129.00", currency: "USD" },
  normalized: slabValidation.normalized,
});
assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
assert.equal(verifyPriceToken(token).ok, true);
assert.equal(verifyPriceToken(`${token}tampered`).ok, false);

const invalidCartLine = await prepareConfiguratorCartLine({
  admin: {},
  payload: validSlab,
  priceToken: "bad-token",
});
assert.equal(invalidCartLine.ok, false);
assert.equal(invalidCartLine.status, 422);
assert.match(invalidCartLine.errors.join(" "), /token/i);

console.log("Wood Configurator QA checks passed");
