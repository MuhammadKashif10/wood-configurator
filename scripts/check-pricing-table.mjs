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
];

const missingKeys = requiredKeys.filter((key) => !process.env[key]);

if (missingKeys.length) {
  console.error(`Missing required DB env keys: ${missingKeys.join(", ")}`);
  process.exit(1);
}

const tableName = process.env.MYSQL_PRICING_TABLE || "wood_configurator_prices";

if (!tableNamePattern.test(tableName)) {
  console.error("MYSQL_PRICING_TABLE may only contain letters, numbers, and underscores.");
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
});

try {
  const [countRows] = await connection.execute(
    `SELECT COUNT(*) as total_rows FROM ${tableName}`,
  );
  const [sampleRows] = await connection.execute(
    `SELECT material_type, product_type, hardware, thickness_key, depth_bucket, width_inches, price_cents, currency, active
       FROM ${tableName}
      ORDER BY id
      LIMIT 3`,
  );

  console.log(`Total rows: ${countRows[0].total_rows}`);
  console.log("Sample rows:");
  console.table(sampleRows);
} finally {
  await connection.end();
}
