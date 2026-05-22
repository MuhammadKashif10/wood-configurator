import { withMysqlTransaction } from "../db/mysql.server.js";
import { validateConfiguratorSelection } from "../validation/configurator-rules.server.js";

const REQUIRED_COLUMNS = [
  "material_type",
  "product_type",
  "hardware",
  "thickness_key",
  "depth_bucket",
  "width_inches",
  "price_cents",
  "currency",
  "active",
];

const tableNamePattern = /^[A-Za-z0-9_]+$/;

const getPricingTableName = () => {
  const tableName = process.env.MYSQL_PRICING_TABLE || "wood_configurator_prices";

  if (!tableNamePattern.test(tableName)) {
    throw new Error("MYSQL_PRICING_TABLE may only contain letters, numbers, and underscores.");
  }

  return tableName;
};

const quoteIdentifier = (identifier) => `\`${identifier}\``;

const parseCsv = (content) => {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const nextChar = content[index + 1];

    if (char === '"' && inQuotes && nextChar === '"') {
      field += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }

      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (inQuotes) {
    throw new Error("CSV has an unterminated quoted field.");
  }

  return rows.filter((csvRow) => csvRow.some((value) => value.trim() !== ""));
};

const normalizeHeader = (value) => value.trim().toLowerCase();

const normalizeRow = (headers, row) =>
  Object.fromEntries(headers.map((header, index) => [header, row[index]?.trim() ?? ""]));

const toInteger = (value) => {
  if (!/^-?\d+$/.test(String(value))) {
    return undefined;
  }

  return Number.parseInt(value, 10);
};

const bucketStart = (bucket) => {
  const match = String(bucket).match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  return match ? Math.ceil(Number(match[1])) : undefined;
};

const validateImportRow = (row, rowNumber) => {
  const errors = [];
  const width = toInteger(row.width_inches);
  const priceCents = toInteger(row.price_cents);
  const active = toInteger(row.active || "1");
  const depthWhole = bucketStart(row.depth_bucket);
  const currency = (row.currency || "USD").toUpperCase();
  const hardware = String(row.hardware || "").trim().toLowerCase();

  if (!Number.isInteger(width) || width <= 0) {
    errors.push(`Row ${rowNumber}: width_inches must be a positive integer.`);
  }

  if (!Number.isInteger(depthWhole)) {
    errors.push(`Row ${rowNumber}: depth_bucket must look like 6-8.`);
  }

  if (!Number.isInteger(priceCents) || priceCents < 0) {
    errors.push(`Row ${rowNumber}: price_cents must be a non-negative integer.`);
  }

  if (![0, 1].includes(active)) {
    errors.push(`Row ${rowNumber}: active must be 0 or 1.`);
  }

  if (!/^[A-Z]{3}$/.test(currency)) {
    errors.push(`Row ${rowNumber}: currency must be a 3-letter currency code.`);
  }

  if (!["yes", "no"].includes(hardware)) {
    errors.push(`Row ${rowNumber}: hardware must be yes or no.`);
  }

  if (errors.length) {
    return { errors };
  }

  const validation = validateConfiguratorSelection({
    material: row.material_type,
    finish: "unfinished",
    productType: row.product_type,
    thickness: row.thickness_key,
    widthWhole: width,
    widthFraction: 0,
    depthWhole,
    depthFraction: 0,
  });

  if (!validation.isValid) {
    return {
      errors: validation.errors.map((error) => `Row ${rowNumber}: ${error}`),
    };
  }

  if (validation.normalized.depthBucket !== row.depth_bucket) {
    return {
      errors: [`Row ${rowNumber}: depth_bucket does not match the configured depth mapping.`],
    };
  }

  return {
    errors: [],
    record: {
      material: validation.normalized.material,
      productType: validation.normalized.productType,
      hardware,
      thicknessKey: validation.normalized.thicknessKey,
      widthInches: validation.normalized.widthPricingInches,
      depthBucket: validation.normalized.depthBucket,
      priceCents,
      currency,
      active,
    },
  };
};

export const parsePricingCsv = (content) => {
  const csvRows = parseCsv(content);

  if (csvRows.length < 2) {
    return { errors: ["CSV must include a header row and at least one data row."] };
  }

  const headers = csvRows[0].map(normalizeHeader);
  const missingColumns = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));

  if (missingColumns.length) {
    return { errors: [`Missing required columns: ${missingColumns.join(", ")}.`] };
  }

  const records = [];
  const errors = [];
  const uniqueKeys = new Set();

  csvRows.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    const result = validateImportRow(normalizeRow(headers, row), rowNumber);

    errors.push(...result.errors);

    if (!result.record) {
      return;
    }

    const key = [
      result.record.material,
      result.record.productType,
      result.record.hardware,
      result.record.thicknessKey,
      result.record.widthInches,
      result.record.depthBucket,
    ].join("|");

    if (uniqueKeys.has(key)) {
      errors.push(`Row ${rowNumber}: duplicate pricing configuration.`);
      return;
    }

    uniqueKeys.add(key);
    records.push(result.record);
  });

  return { records, errors };
};

export const replacePricingFromCsv = async (content) => {
  const parsed = parsePricingCsv(content);

  if (parsed.errors.length) {
    return {
      ok: false,
      errors: parsed.errors,
      importedCount: 0,
    };
  }

  const tableName = getPricingTableName();

  await withMysqlTransaction(async (connection) => {
    const [columns] = await connection.execute(`SHOW COLUMNS FROM ${quoteIdentifier(tableName)}`);
    const existingColumns = new Set(columns.map((column) => column.Field));
    const insertColumns = [
      "material_type",
      "product_type",
      "hardware",
      "thickness_key",
      "depth_bucket",
      "width_inches",
      "price_cents",
      "currency",
      "active",
    ];
    const legacyColumnValues = {
      material: (record) => record.material,
      finish: () => "unfinished",
      thickness: (record) => record.thicknessKey,
      depth: (record) => record.depthBucket,
    };

    Object.keys(legacyColumnValues).forEach((columnName) => {
      if (existingColumns.has(columnName)) {
        insertColumns.push(columnName);
      }
    });

    await connection.execute(`TRUNCATE TABLE ${quoteIdentifier(tableName)}`);

    for (const record of parsed.records) {
      const valuesByColumn = {
        material_type: record.material,
        product_type: record.productType,
        hardware: record.hardware,
        thickness_key: record.thicknessKey,
        depth_bucket: record.depthBucket,
        width_inches: record.widthInches,
        price_cents: record.priceCents,
        currency: record.currency,
        active: record.active,
      };

      Object.entries(legacyColumnValues).forEach(([columnName, getValue]) => {
        if (existingColumns.has(columnName)) {
          valuesByColumn[columnName] = getValue(record);
        }
      });

      await connection.execute(
        `INSERT INTO ${quoteIdentifier(tableName)}
          (${insertColumns.map(quoteIdentifier).join(", ")})
         VALUES (${insertColumns.map(() => "?").join(", ")})`,
        insertColumns.map((columnName) => valuesByColumn[columnName]),
      );
    }
  });

  return {
    ok: true,
    errors: [],
    importedCount: parsed.records.length,
  };
};

export const validatePricingCsv = (content) => {
  const parsed = parsePricingCsv(content);

  return {
    ok: parsed.errors.length === 0,
    errors: parsed.errors,
    validCount: parsed.records?.length ?? 0,
  };
};
