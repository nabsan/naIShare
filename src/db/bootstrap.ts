import type { Pool } from "pg";

import type { AppConfig } from "../config/types.js";

export async function ensureDatabaseReady(pool: Pool, config: AppConfig): Promise<void> {
  const dimensions = config.embeddings.dimensions;

  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error(`Invalid embedding dimensions: ${dimensions}`);
  }

  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
  await pool.query(
    `
      ALTER TABLE notes
      ADD COLUMN IF NOT EXISTS ingest_version INTEGER NOT NULL DEFAULT 3
    `
  );
  await pool.query(
    `
      ALTER TABLE note_chunks
      ALTER COLUMN embedding TYPE vector(${dimensions})
      USING embedding::vector(${dimensions})
    `
  );
}
