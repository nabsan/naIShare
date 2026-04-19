import type { EmbeddingProvider } from "../embeddings/provider.js";
import type { NotesRepository } from "../db/notes-repository.js";
import type { SearchResultItem } from "./types.js";

export class SearchService {
  public constructor(
    private readonly repository: NotesRepository,
    private readonly embeddingProvider: EmbeddingProvider | null
  ) {}

  public async searchNotes(query: string, topK: number): Promise<SearchResultItem[]> {
    const terms = tokenize(query);
    const keywordResults = await this.repository.searchNotes(query, topK);
    const semanticResults = await this.semanticSearch(query, topK * 3);
    return diversifyByNote(
      mergeResults(keywordResults, rerankSemantic(semanticResults, terms), topK * 2),
      topK
    );
  }

  public async relatedNotes(text: string, topK: number): Promise<SearchResultItem[]> {
    const semanticResults = await this.semanticSearch(text, topK * 3);
    return diversifyByNote(rerankSemantic(semanticResults, tokenize(text)), topK);
  }

  private async semanticSearch(text: string, topK: number): Promise<SearchResultItem[]> {
    if (!this.embeddingProvider) {
      return [];
    }

    try {
      const embedded = await this.embeddingProvider.embed([text]);
      const vector = embedded.vectors[0];

      if (!vector) {
        return [];
      }

      return await this.repository.searchByEmbedding(vector, topK);
    } catch {
    return [];
  }
}
}

function mergeResults(
  keywordResults: SearchResultItem[],
  semanticResults: SearchResultItem[],
  topK: number
): SearchResultItem[] {
  const merged = new Map<string, SearchResultItem>();

  for (const item of keywordResults) {
    merged.set(makeKey(item), item);
  }

  for (const item of semanticResults) {
    const key = makeKey(item);
    const existing = merged.get(key);

    if (!existing) {
      merged.set(key, item);
      continue;
    }

    merged.set(key, {
      ...existing,
      score: Math.max(existing.score, item.score + 0.5),
      tags: dedupe([...existing.tags, ...item.tags]),
      debug: {
        lexicalScore: Math.max(existing.debug.lexicalScore, item.debug.lexicalScore),
        semanticScore:
          existing.debug.semanticScore ?? item.debug.semanticScore ?? null,
        pathMatchCount: Math.max(existing.debug.pathMatchCount, item.debug.pathMatchCount),
        titleMatchCount: Math.max(existing.debug.titleMatchCount, item.debug.titleMatchCount),
        tagMatchCount: Math.max(existing.debug.tagMatchCount, item.debug.tagMatchCount)
      },
      matchSource:
        existing.matchSource === item.matchSource
          ? existing.matchSource
          : "hybrid"
    });
  }

  return [...merged.values()].sort((left, right) => right.score - left.score).slice(0, topK);
}

function makeKey(item: SearchResultItem): string {
  return `${item.notePath}::${item.headingPath}::${item.snippet}`;
}

function rerankSemantic(
  items: SearchResultItem[],
  terms: string[]
): SearchResultItem[] {
  return items
    .map((item) => {
      const titleMatchCount = countMatches(item.title, terms);
      const pathMatchCount = countMatches(item.notePath, terms);
      const tagMatchCount = item.tags.reduce(
        (sum, tag) => sum + countMatches(tag, terms),
        0
      );
      const lexicalBoost =
        titleMatchCount * 0.18 + pathMatchCount * 0.08 + tagMatchCount * 0.14;
      const semanticScore = item.debug.semanticScore ?? item.score;

      return {
        ...item,
        score: semanticScore + lexicalBoost,
        debug: {
          lexicalScore: lexicalBoost,
          semanticScore,
          pathMatchCount,
          titleMatchCount,
          tagMatchCount
        }
      };
    })
    .sort((left, right) => right.score - left.score);
}

function countMatches(value: string, terms: string[]): number {
  const normalized = value.toLowerCase();
  return terms.reduce(
    (count, term) => count + (normalized.includes(term) ? 1 : 0),
    0
  );
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2);
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

function diversifyByNote(items: SearchResultItem[], topK: number): SearchResultItem[] {
  const counts = new Map<string, number>();
  const diversified: SearchResultItem[] = [];

  for (const item of items) {
    const currentCount = counts.get(item.notePath) ?? 0;
    if (currentCount >= 2) {
      continue;
    }

    diversified.push(item);
    counts.set(item.notePath, currentCount + 1);

    if (diversified.length >= topK) {
      break;
    }
  }

  return diversified;
}
