import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import mysql from "mysql2/promise";

const envPath = path.resolve(process.cwd(), ".env");
const tableNamePattern = /^[A-Za-z0-9_]+$/;

const parseEnvLine = (line) => {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);

  if (!match) {
    return undefined;
  }

  const [, key, rawValue] = match;
  const value = rawValue.replace(/^(['"])(.*)\1$/, "$2");

  return [key, value];
};

if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);

  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith("#")) {
      continue;
    }

    const parsed = parseEnvLine(line);

    if (parsed && process.env[parsed[0]] === undefined) {
      process.env[parsed[0]] = parsed[1];
    }
  }
}

const requiredKeys = [
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_DATABASE",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_PRICING_TABLE",
];

const missingKeys = requiredKeys.filter((key) => !process.env[key]);

if (missingKeys.length) {
  console.error(`Missing required DB env keys: ${missingKeys.join(", ")}`);
  process.exit(1);
}

const tableName = process.env.MYSQL_PRICING_TABLE;

if (!tableNamePattern.test(tableName)) {
  console.error("MYSQL_PRICING_TABLE may only contain letters, numbers, and underscores.");
  process.exit(1);
}

const quoteIdentifier = (identifier) => `\`${identifier}\``;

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

const table = quoteIdentifier(tableName);

const columnDefinitions = {
  material_type: "VARCHAR(64) NOT NULL DEFAULT ''",
  hardware: "VARCHAR(64) NOT NULL DEFAULT 'no'",
};

try {
  await connection.execute(`
    CREATE TABLE IF NOT EXISTS ${table} (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      material_type VARCHAR(64) NOT NULL,
      product_type VARCHAR(64) NOT NULL,
      hardware VARCHAR(64) NOT NULL DEFAULT 'no',
      thickness_key VARCHAR(32) NOT NULL,
      depth_bucket VARCHAR(32) NOT NULL,
      width_inches INT NOT NULL,
      price_cents INT NOT NULL,
      currency CHAR(3) NOT NULL DEFAULT 'USD',
      active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_configurator_price (
        material_type,
        product_type,
        hardware,
        thickness_key,
        depth_bucket,
        width_inches
      ),
      KEY idx_configurator_active_lookup (
        material_type,
        product_type,
        hardware,
        thickness_key,
        depth_bucket,
        width_inches,
        active
      )
    )
  `);

  const [columns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = :database
        AND TABLE_NAME = :tableName`,
    {
      database: process.env.MYSQL_DATABASE,
      tableName,
    },
  );
  const existingColumns = new Set(columns.map((column) => column.COLUMN_NAME));

  for (const [columnName, definition] of Object.entries(columnDefinitions)) {
    if (!existingColumns.has(columnName)) {
      await connection.execute(
        `ALTER TABLE ${table} ADD COLUMN ${quoteIdentifier(columnName)} ${definition}`,
      );
    }
  }

  const [indexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = :database
        AND TABLE_NAME = :tableName`,
    {
      database: process.env.MYSQL_DATABASE,
      tableName,
    },
  );
  const existingIndexes = new Set(indexes.map((index) => index.INDEX_NAME));

  if (!existingIndexes.has("idx_configurator_requested_lookup")) {
    await connection.execute(`
      CREATE INDEX idx_configurator_requested_lookup
      ON ${table} (
        material_type,
        product_type,
        hardware,
        thickness_key,
        depth_bucket,
        width_inches,
        active
      )
    `);
  }

  if (!existingIndexes.has("idx_configurator_active_lookup")) {
    await connection.execute(`
      CREATE INDEX idx_configurator_active_lookup
      ON ${table} (
        material_type,
        product_type,
        hardware,
        thickness_key,
        depth_bucket,
        width_inches,
        active
      )
    `);
  }

  const [tables] = await connection.execute(
    `SELECT TABLE_NAME
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = :database
        AND TABLE_NAME = :tableName`,
    {
      database: process.env.MYSQL_DATABASE,
      tableName,
    },
  );

  if (tables.length !== 1) {
    throw new Error("Pricing table was not found after creation.");
  }

  console.log(`Pricing table ready: ${tableName}`);
} finally {
  await connection.end();
}
