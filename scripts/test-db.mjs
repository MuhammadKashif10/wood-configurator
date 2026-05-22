import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import mysql from "mysql2/promise";

const envPath = path.resolve(process.cwd(), ".env");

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
  const [rows] = await connection.execute("SELECT 1 AS ok");

  if (rows?.[0]?.ok !== 1) {
    throw new Error("Unexpected DB test query result.");
  }

  console.log("Database connection successful.");
} finally {
  await connection.end();
}
