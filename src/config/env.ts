import dotenv from "dotenv";
import { z } from "zod";

import type { AppConfig } from "./types.js";

dotenv.config();

const booleanFromEnv = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value, ctx) => {
    if (value === "true" || value === "1" || value === "yes" || value === "on") {
      return true;
    }

    if (value === "false" || value === "0" || value === "no" || value === "off") {
      return false;
    }

    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid boolean value: ${value}`
    });

    return z.NEVER;
  });

const envSchema = z.object({
  NAISHARE_APP_NAME: z.string().default("naIShare"),
  NAISHARE_NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NAISHARE_LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  NAISHARE_OBSIDIAN_ROOT: z.string().default("F:\\tools\\obsidian"),
  NAISHARE_DB_HOST: z.string().default("127.0.0.1"),
  NAISHARE_DB_PORT: z.coerce.number().int().positive().default(5433),
  NAISHARE_DB_NAME: z.string().default("naishare"),
  NAISHARE_DB_USER: z.string().default("naishare"),
  NAISHARE_DB_PASSWORD: z.string().default("naishare_dev_password"),
  NAISHARE_DB_SSL: booleanFromEnv.default("false"),
  NAISHARE_EMBEDDING_PROVIDER: z.enum(["openai", "ollama"]).default("ollama"),
  NAISHARE_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),
  NAISHARE_OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  NAISHARE_OPENAI_API_KEY: z.string().default(""),
  NAISHARE_OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  NAISHARE_OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  NAISHARE_OLLAMA_EMBEDDING_MODEL: z.string().default("nomic-embed-text"),
  NAISHARE_MCP_TRANSPORT: z.enum(["stdio"]).default("stdio")
});

export function loadAppConfig(): AppConfig {
  const env = envSchema.parse(process.env);

  return {
    appName: env.NAISHARE_APP_NAME,
    nodeEnv: env.NAISHARE_NODE_ENV,
    logLevel: env.NAISHARE_LOG_LEVEL,
    obsidianRoot: env.NAISHARE_OBSIDIAN_ROOT,
    database: {
      host: env.NAISHARE_DB_HOST,
      port: env.NAISHARE_DB_PORT,
      database: env.NAISHARE_DB_NAME,
      user: env.NAISHARE_DB_USER,
      password: env.NAISHARE_DB_PASSWORD,
      ssl: env.NAISHARE_DB_SSL
    },
    embeddings: {
      provider: env.NAISHARE_EMBEDDING_PROVIDER,
      dimensions: env.NAISHARE_EMBEDDING_DIMENSIONS,
      openai: {
        baseUrl: env.NAISHARE_OPENAI_BASE_URL,
        apiKey: env.NAISHARE_OPENAI_API_KEY,
        model: env.NAISHARE_OPENAI_EMBEDDING_MODEL
      },
      ollama: {
        baseUrl: env.NAISHARE_OLLAMA_BASE_URL,
        model: env.NAISHARE_OLLAMA_EMBEDDING_MODEL
      }
    },
    mcp: {
      transport: env.NAISHARE_MCP_TRANSPORT
    }
  };
}
