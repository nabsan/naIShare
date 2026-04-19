import type { AppConfig } from "../../config/types.js";
import type { EmbeddingProvider, EmbeddingResult } from "../provider.js";

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  public readonly kind = "ollama" as const;
  public readonly model: string;

  public constructor(private readonly config: AppConfig) {
    this.model = config.embeddings.ollama.model;
  }

  public async embed(texts: string[]): Promise<EmbeddingResult> {
    const endpoint = new URL("/api/embed", this.config.embeddings.ollama.baseUrl).toString();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        input: texts
      })
    });

    if (!response.ok) {
      throw new Error(
        `OLLAMA_EMBEDDINGS_HTTP_${response.status}: ${await response.text()}`
      );
    }

    const json = (await response.json()) as {
      embeddings?: number[][];
      embedding?: number[];
    };
    const vectors = json.embeddings ?? (json.embedding ? [json.embedding] : []);

    if (vectors.length !== texts.length) {
      throw new Error(
        `OLLAMA_EMBEDDINGS_INVALID_RESPONSE: expected ${texts.length} vectors, got ${vectors.length}`
      );
    }

    return {
      provider: this.kind,
      model: this.model,
      dimensions: vectors[0]?.length ?? this.config.embeddings.dimensions,
      vectors
    };
  }
}
