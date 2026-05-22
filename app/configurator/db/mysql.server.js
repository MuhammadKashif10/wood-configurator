import mysql from "mysql2/promise";

import { getMysqlConfig } from "../../config/env.server.js";

let pool;

export const getMysqlPool = () => {
  if (!pool) {
    const mysqlConfig = getMysqlConfig();

    pool = mysql.createPool({
      host: mysqlConfig.host,
      port: mysqlConfig.port,
      database: mysqlConfig.database,
      user: mysqlConfig.user,
      password: mysqlConfig.password,
      waitForConnections: true,
      connectionLimit: mysqlConfig.connectionLimit,
      namedPlaceholders: true,
      ...(mysqlConfig.ssl
        ? { ssl: { rejectUnauthorized: mysqlConfig.sslRejectUnauthorized } }
        : {}),
    });
  }

  return pool;
};

export const queryMysql = async (sql, values = {}) => {
  const [rows] = await getMysqlPool().execute(sql, values);

  return rows;
};

export const withMysqlTransaction = async (callback) => {
  const connection = await getMysqlPool().getConnection();

  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();

    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

export const closeMysqlPool = async () => {
  if (!pool) {
    return;
  }

  await pool.end();
  pool = undefined;
};
