const optional = (name, fallback = "") => process.env[name] ?? fallback;

const required = (name) => {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
};

const numberFromEnv = (name, fallback) => {
  const rawValue = optional(name, String(fallback));
  const value = Number.parseInt(rawValue, 10);

  if (Number.isNaN(value)) {
    throw new Error(`Environment variable ${name} must be a number`);
  }

  return value;
};

const booleanFromEnv = (name, fallback = false) => {
  const rawValue = optional(name, String(fallback)).toLowerCase();

  return ["1", "true", "yes", "on"].includes(rawValue);
};

export const getMysqlConfig = () => ({
  host: required("MYSQL_HOST"),
  port: numberFromEnv("MYSQL_PORT", 3306),
  database: required("MYSQL_DATABASE"),
  user: required("MYSQL_USER"),
  password: required("MYSQL_PASSWORD"),
  ssl: booleanFromEnv("MYSQL_SSL", true),
  sslRejectUnauthorized: booleanFromEnv("MYSQL_SSL_REJECT_UNAUTHORIZED", true),
  connectionLimit: numberFromEnv("MYSQL_CONNECTION_LIMIT", 10),
});

export const isConfiguratorDebugEnabled = () =>
  booleanFromEnv("CONFIGURATOR_DEBUG", false) || process.env.NODE_ENV !== "production";
