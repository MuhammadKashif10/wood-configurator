import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import mysql from "mysql2/promise";

import { parsePricingCsv } from "../app/configurator/admin/csv-pricing-import.server.js";

const REQUIRED_ENV_KEYS = [
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_DATABASE",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_PRICING_TABLE",
];
const TABLE_NAME_PATTERN = /^[A-Za-z0-9_]+$/;
const envPath = path.resolve(process.cwd(), ".env");
const csvPath = path.resolve(process.cwd(), process.argv[2] || "slab_pricing_pilot_mat10.csv");

const parseEnvLine = (line) => {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);

  if (!match) {
    return undefined;
  }

  const [, key, rawValue] = match;
  return [key, rawValue.replace(/^(['"])(.*)\1$/, "$2")];
};

if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .forEach((line) => {
      if (!line.trim() || line.trimStart().startsWith("#")) {
        return;
      }

      const parsed = parseEnvLine(line);

      if (parsed && process.env[parsed[0]] === undefined) {
        process.env[parsed[0]] = parsed[1];
      }
    });
}

const missingEnvKeys = REQUIRED_ENV_KEYS.filter((key) => !process.env[key]);

if (missingEnvKeys.length) {
  console.error(`Missing required DB env keys: ${missingEnvKeys.join(", ")}`);
  process.exit(1);
}

const tableName = process.env.MYSQL_PRICING_TABLE;

if (!TABLE_NAME_PATTERN.test(tableName)) {
  console.error("MYSQL_PRICING_TABLE may only contain letters, numbers, and underscores.");
  process.exit(1);
}

if (!fs.existsSync(csvPath)) {
  console.error(`CSV file not found: ${path.basename(csvPath)}`);
  process.exit(1);
}

const content = fs.readFileSync(csvPath, "utf8");
const parsed = parsePricingCsv(content);

if (parsed.errors.length) {
  console.error("CSV validation failed:");
  parsed.errors.slice(0, 25).forEach((error) => console.error(error));

  if (parsed.errors.length > 25) {
    console.error(`...and ${parsed.errors.length - 25} more errors.`);
  }

  process.exit(1);
}

const connection = await mysql.createConnection({
  host: process.env.MYSQL_HOST,
  port: Number.parseInt(process.env.MYSQL_PORT, 10),
  database: process.env.MYSQL_DATABASE,
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  ssl:
    process.env.MYSQL_SSL === "true"
      ? { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== "false" }
      : undefined,
  namedPlaceholders: true,
});

const table = `\`${tableName}\``;

try {
  await connection.beginTransaction();
  await connection.execute(`TRUNCATE TABLE ${table}`);

  const [tableColumns] = await connection.execute(`SHOW COLUMNS FROM ${table}`);
  const existingColumns = new Set(tableColumns.map((column) => column.Field));
  const columns = [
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
      columns.push(columnName);
    }
  });
  const batchSize = 500;

  for (let index = 0; index < parsed.records.length; index += batchSize) {
    const batch = parsed.records.slice(index, index + batchSize);
    const placeholders = batch
      .map(() => `(${columns.map(() => "?").join(", ")})`)
      .join(", ");
    const values = batch.flatMap((record) => {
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

      return columns.map((columnName) => valuesByColumn[columnName]);
    });

    await connection.query(
      `INSERT INTO ${table}
        (${columns.map((column) => `\`${column}\``).join(", ")})
       VALUES ${placeholders}`,
      values,
    );
  }

  await connection.commit();
  console.log(`Imported rows: ${parsed.records.length}`);
} catch (error) {
  await connection.rollback();
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await connection.end();
}
