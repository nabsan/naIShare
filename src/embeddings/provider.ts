import type { AppConfig } from "../config/types.js";

export interface EmbeddingResult {
  provider: "openai" | "ollama";
  model: string;
  dimensions: number;
  vectors: number[][];
}

export interface EmbeddingProvider {
  readonly kind: "openai" | "ollama";
  readonly model: string;
  embed(texts: string[]): Promise<EmbeddingResult>;
}

export async function createEmbeddingProvider(
  config: AppConfig
): Promise<EmbeddingProvider> {
  if (config.embeddings.provider === "openai") {
    const { OpenAIEmbeddingProvider } = await import("./providers/openai.js");
    return new OpenAIEmbeddingProvider(config);
  }

  const { OllamaEmbeddingProvider } = await import("./providers/ollama.js");
  return new OllamaEmbeddingProvider(config);
}

export function isEmbeddingProviderConfigured(config: AppConfig): boolean {
  if (config.embeddings.provider === "openai") {
    return Boolean(config.embeddings.openai.apiKey);
  }

  return Boolean(config.embeddings.ollama.baseUrl && config.embeddings.ollama.model);
}
