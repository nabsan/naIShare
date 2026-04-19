import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import type { AppConfig } from "../config/types.js";
import { ensureDatabaseReady } from "../db/bootstrap.js";
import { createDbPool } from "../db/client.js";
import { NotesRepository } from "../db/notes-repository.js";
import { createEmbeddingProvider, isEmbeddingProviderConfigured } from "../embeddings/provider.js";
import { SearchService } from "../search/service.js";
import { errorEnvelope, okEnvelope } from "./response.js";

export async function startMcpServer(config: AppConfig): Promise<void> {
  const pool = createDbPool(config);
  await ensureDatabaseReady(pool, config);
  const repository = new NotesRepository(pool);
  const embeddingProvider = isEmbeddingProviderConfigured(config)
    ? await createEmbeddingProvider(config)
    : null;
  const searchService = new SearchService(repository, embeddingProvider);
  const server = new McpServer({
    name: config.appName,
    version: "0.1.0"
  });

  server.tool(
    "search_notes",
    {
      query: z.string(),
      topK: z.number().int().positive().max(20).default(5),
      includeDebug: z.boolean().default(false)
    },
    async ({ query, topK, includeDebug }) => {
      const results = await searchService.searchNotes(query, topK);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              okEnvelope("search_notes", {
                query,
                topK,
                items: mapSearchResults(results, includeDebug)
              })
            )
          }
        ]
      };
    }
  );

  server.tool(
    "get_note",
    {
      path: z.string()
    },
    async ({ path }) => {
      const note = await repository.getNote(path);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              note
                ? okEnvelope("get_note", note)
                : errorEnvelope("get_note", "NOT_FOUND", `No note found for path=${path}`)
            )
          }
        ]
      };
    }
  );

  server.tool(
    "list_recent_notes",
    {
      topK: z.number().int().positive().max(50).default(10)
    },
    async ({ topK }) => {
      const items = await repository.listRecentNotes(topK);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(okEnvelope("list_recent_notes", { topK, items }))
          }
        ]
      };
    }
  );

  server.tool(
    "find_by_tag",
    {
      tag: z.string()
    },
    async ({ tag }) => {
      const items = await repository.findByTag(tag, 20);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(okEnvelope("find_by_tag", { tag, items }))
          }
        ]
      };
    }
  );

  server.tool(
    "related_notes",
    {
      text: z.string(),
      topK: z.number().int().positive().max(20).default(5),
      includeDebug: z.boolean().default(false)
    },
    async ({ text, topK, includeDebug }) => {
      const items = await searchService.relatedNotes(text, topK);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              items.length > 0
                ? okEnvelope("related_notes", {
                    text,
                    topK,
                    items: mapSearchResults(items, includeDebug)
                  })
                : errorEnvelope(
                    "related_notes",
                    "NO_VECTOR_RESULTS",
                    "No semantic results are available yet. Ingest embeddings first or verify the provider configuration."
                  )
            )
          }
        ]
      };
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function mapSearchResults(
  items: Array<{
    notePath: string;
    title: string;
    score: number;
    snippet: string;
    headingPath: string;
    tags: string[];
    matchSource: "keyword" | "semantic" | "hybrid";
    debug: {
      lexicalScore: number;
      semanticScore: number | null;
      pathMatchCount: number;
      titleMatchCount: number;
      tagMatchCount: number;
    };
  }>,
  includeDebug: boolean
): Array<Record<string, unknown>> {
  return items.map((item) => ({
    notePath: item.notePath,
    title: item.title,
    score: item.score,
    snippet: item.snippet,
    headingPath: item.headingPath,
    tags: item.tags,
    matchSource: item.matchSource,
    ...(includeDebug ? { debug: item.debug } : {})
  }));
}
