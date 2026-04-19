export type EmbeddingProviderKind = "openai" | "ollama";

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

export interface OpenAIEmbeddingConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface OllamaEmbeddingConfig {
  baseUrl: string;
  model: string;
}

export interface EmbeddingConfig {
  provider: EmbeddingProviderKind;
  dimensions: number;
  openai: OpenAIEmbeddingConfig;
  ollama: OllamaEmbeddingConfig;
}

export interface McpConfig {
  transport: "stdio";
}

export interface AppConfig {
  appName: string;
  nodeEnv: "development" | "test" | "production";
  logLevel: "debug" | "info" | "warn" | "error";
  obsidianRoot: string;
  database: DatabaseConfig;
  embeddings: EmbeddingConfig;
  mcp: McpConfig;
}

