import { Pool } from "pg";

import type { AppConfig } from "../config/types.js";

export function createDbPool(config: AppConfig): Pool {
  return new Pool({
    host: config.database.host,
    port: config.database.port,
    database: config.database.database,
    user: config.database.user,
    password: config.database.password,
    ssl: config.database.ssl ? { rejectUnauthorized: false } : false
  });
}

