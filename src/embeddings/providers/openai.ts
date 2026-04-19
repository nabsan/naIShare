import type { AppConfig } from "../../config/types.js";
import type { EmbeddingProvider, EmbeddingResult } from "../provider.js";

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  public readonly kind = "openai" as const;
  public readonly model: string;

  public constructor(private readonly config: AppConfig) {
    this.model = config.embeddings.openai.model;
  }

  public async embed(texts: string[]): Promise<EmbeddingResult> {
    const response = await fetch(
      new URL("/embeddings", this.config.embeddings.openai.baseUrl).toString(),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.embeddings.openai.apiKey}`
        },
        body: JSON.stringify({
          model: this.model,
          input: texts,
          dimensions: this.config.embeddings.dimensions
        })
      }
    );

    if (!response.ok) {
      throw new Error(
        `OPENAI_EMBEDDINGS_HTTP_${response.status}: ${await response.text()}`
      );
    }

    const json = (await response.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const vectors = json.data?.map((item) => item.embedding ?? []) ?? [];

    if (vectors.length !== texts.length) {
      throw new Error(
        `OPENAI_EMBEDDINGS_INVALID_RESPONSE: expected ${texts.length} vectors, got ${vectors.length}`
      );
    }

    return {
      provider: this.kind,
      model: this.model,
      dimensions: this.config.embeddings.dimensions,
      vectors
    };
  }
}
