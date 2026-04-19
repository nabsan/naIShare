import type { AppConfig } from "../config/types.js";
import { ensureDatabaseReady } from "../db/bootstrap.js";
import { createDbPool } from "../db/client.js";
import { NotesRepository } from "../db/notes-repository.js";
import { createEmbeddingProvider, isEmbeddingProviderConfigured } from "../embeddings/provider.js";
import { SearchService } from "./service.js";

interface SearchCommandOptions {
  query: string;
  topK: number;
  includeDebug: boolean;
  json: boolean;
}

export async function runSearchCommand(
  config: AppConfig,
  args: string[]
): Promise<void> {
  const options = parseSearchArgs(args);
  const pool = createDbPool(config);

  try {
    await ensureDatabaseReady(pool, config);
    const repository = new NotesRepository(pool);
    const embeddingProvider = isEmbeddingProviderConfigured(config)
      ? await createEmbeddingProvider(config)
      : null;
    const searchService = new SearchService(repository, embeddingProvider);
    const items = await searchService.searchNotes(options.query, options.topK);

    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            command: "search",
            query: options.query,
            topK: options.topK,
            items
          },
          null,
          2
        )
      );
      return;
    }

    if (items.length === 0) {
      console.log(`No results for "${options.query}"`);
      return;
    }

    console.log(`Results for "${options.query}"`);
    console.log("");

    items.forEach((item, index) => {
      console.log(`${index + 1}. ${item.title}`);
      console.log(`   path: ${item.notePath}`);
      if (item.headingPath) {
        console.log(`   heading: ${item.headingPath}`);
      }
      console.log(`   score: ${item.score.toFixed(4)} (${item.matchSource})`);
      if (item.tags.length > 0) {
        console.log(`   tags: ${item.tags.join(", ")}`);
      }
      console.log(`   ${compactSnippet(item.snippet)}`);
      if (options.includeDebug) {
        console.log(`   debug: ${JSON.stringify(item.debug)}`);
      }
      console.log("");
    });
  } finally {
    await pool.end();
  }
}

function parseSearchArgs(args: string[]): SearchCommandOptions {
  let topK = 5;
  let includeDebug = false;
  let json = false;
  const queryParts: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--topK" || arg === "--top-k" || arg === "-k") {
      const value = args[index + 1];
      if (!value) {
        throw new Error(`Missing value for ${arg}`);
      }

      topK = parsePositiveInt(value, arg);
      index += 1;
      continue;
    }

    if (arg === "--debug") {
      includeDebug = true;
      continue;
    }

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg?.startsWith("-")) {
      throw new Error(`Unknown search option: ${arg}`);
    }

    if (arg) {
      queryParts.push(arg);
    }
  }

  const query = queryParts.join(" ").trim();
  if (!query) {
    throw new Error('Usage: npm run search -- "query text" [--topK 5] [--debug] [--json]');
  }

  return {
    query,
    topK,
    includeDebug,
    json
  };
}

function parsePositiveInt(value: string, optionName: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${optionName} value: ${value}`);
  }

  return parsed;
}

function compactSnippet(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
