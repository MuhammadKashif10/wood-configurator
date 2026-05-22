import { queryMysql } from "../db/mysql.server.js";
import { configuratorDebug } from "../logging.server.js";

import { createPriceToken } from "./price-token.server.js";
import { validateConfiguratorSelection } from "../validation/configurator-rules.server.js";

const tableNamePattern = /^[A-Za-z0-9_]+$/;

const getPricingTableName = () => {
  const tableName = process.env.MYSQL_PRICING_TABLE || "wood_configurator_prices";

  if (!tableNamePattern.test(tableName)) {
    throw new Error("MYSQL_PRICING_TABLE may only contain letters, numbers, and underscores.");
  }

  return tableName;
};

const toPriceResponse = (row, normalized) => {
  const price = {
    cents: Number(row.price_cents),
    amount: (Number(row.price_cents) / 100).toFixed(2),
    currency: row.currency || "USD",
  };

  return {
    price,
    normalized,
    priceToken: createPriceToken({ price, normalized }),
  };
};

const getLookupHardware = (payload, productType) => {
  if (typeof payload.hardware === "string" && payload.hardware.trim()) {
    return payload.hardware.trim().toLowerCase();
  }

  return productType === "shelf-with-hardware" ? "yes" : "no";
};

const quoteIdentifier = (identifier) => `\`${identifier}\``;

const getPricingColumns = async (tableName) => {
  const rows = await queryMysql(`SHOW COLUMNS FROM ${quoteIdentifier(tableName)}`);

  return new Set(rows.map((row) => row.Field));
};

const pickColumn = (columns, canonical, legacy) => {
  if (columns.has(canonical)) {
    return canonical;
  }

  if (legacy && columns.has(legacy)) {
    return legacy;
  }

  throw new Error(`Pricing table is missing required column: ${canonical}`);
};

const getLegacyProductType = (productType, columns) => {
  if (productType === "shelf-with-hardware" && !columns.has("material_type")) {
    return "shelf";
  }

  return productType;
};

export const getConfiguratorPriceLookupParameters = (payload, normalized) => ({
  materialType: normalized.material,
  productType: normalized.productType,
  hardware: getLookupHardware(payload, normalized.productType),
  thicknessKey: normalized.thicknessKey,
  widthPricingInches: normalized.widthPricingInches,
  depthBucket: normalized.depthBucket,
});

export const lookupConfiguratorPrice = async (payload) => {
  configuratorDebug("Configurator pricing lookup payload", payload);

  const validation = validateConfiguratorSelection(payload);

  configuratorDebug("Configurator pricing normalized payload", {
    errors: validation.errors,
    isValid: validation.isValid,
    normalized: validation.normalized,
  });

  if (!validation.isValid) {
    return {
      ok: false,
      status: 422,
      errors: validation.errors,
    };
  }

  const tableName = getPricingTableName();
  const columns = await getPricingColumns(tableName);
  const { normalized } = validation;
  const sqlParameters = getConfiguratorPriceLookupParameters(payload, normalized);
  const materialColumn = pickColumn(columns, "material_type", "material");
  const thicknessColumn = pickColumn(columns, "thickness_key", "thickness");
  const depthColumn = pickColumn(columns, "depth_bucket", "depth");
  const legacyProductType = getLegacyProductType(
    sqlParameters.productType,
    columns,
  );
  const productTypeFilter =
    legacyProductType === sqlParameters.productType
      ? "product_type = :productType"
      : "product_type IN (:productType, :legacyProductType)";
  const finishFilter = columns.has("finish") ? "AND finish = :finish" : "";

  configuratorDebug("Configurator pricing final normalized lookup payload", normalized);
  configuratorDebug("Configurator pricing SQL parameters", {
    tableName,
    materialColumn,
    thicknessColumn,
    depthColumn,
    ...sqlParameters,
  });

  const rows = await queryMysql(
    `SELECT price_cents, currency
       FROM ${quoteIdentifier(tableName)}
      WHERE ${quoteIdentifier(materialColumn)} = :materialType
        AND ${productTypeFilter}
        AND hardware = :hardware
        ${finishFilter}
        AND ${quoteIdentifier(thicknessColumn)} = :thicknessKey
        AND width_inches = :widthPricingInches
        AND ${quoteIdentifier(depthColumn)} = :depthBucket
        AND active = 1
      LIMIT 1`,
    {
      ...sqlParameters,
      finish: normalized.finish,
      legacyProductType,
    },
  );

  configuratorDebug("Configurator pricing SQL result", {
    rowCount: rows.length,
    priceCents: rows[0]?.price_cents,
    currency: rows[0]?.currency,
  });

  if (rows.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "No pricing row found for this configuration.",
      errors: ["No pricing row found for this configuration."],
      normalized,
    };
  }

  return {
    ok: true,
    status: 200,
    ...toPriceResponse(rows[0], normalized),
  };
};
