import type { Pool, PoolClient } from "pg";

import type { EmbeddingProvider } from "../embeddings/provider.js";
import type { VaultNote } from "../ingest/obsidian-source.js";
import type { SearchResultItem } from "../search/types.js";

const INGEST_VERSION = 3;

interface StoredNoteRow {
  id: number;
  path: string;
  file_hash: string;
  has_embeddings: boolean;
  ingest_version: number;
}

export interface UpsertNoteChunkInput {
  chunkIndex: number;
  headingPath: string;
  content: string;
  tokenEstimate: number;
  embedding: number[] | null;
}

export interface UpsertNoteInput {
  path: string;
  title: string;
  sourceMtime: Date;
  ingestVersion: number;
  fileHash: string;
  frontmatter: Record<string, unknown>;
  rawMarkdown: string;
  tags: string[];
  chunks: UpsertNoteChunkInput[];
}

export interface IngestPersistenceStats {
  filesSeen: number;
  filesChanged: number;
  filesDeleted: number;
  chunksWritten: number;
  embeddingsWritten: number;
  embeddingProvider: string | null;
  embeddingWarnings: string[];
}

export interface NoteRecord {
  path: string;
  title: string;
  frontmatter: Record<string, unknown>;
  rawMarkdown: string;
  sourceMtime: string;
  updatedAt: string;
}

export class NotesRepository {
  public constructor(private readonly pool: Pool) {}

  public async persistVault(
    notes: VaultNote[],
    embeddingProvider: EmbeddingProvider | null
  ): Promise<IngestPersistenceStats> {
    const client = await this.pool.connect();

    try {
      await client.query("BEGIN");

      const existingRows = await client.query<StoredNoteRow>(
        `
          SELECT
            n.id,
            n.path,
            n.file_hash,
            n.ingest_version,
            EXISTS (
              SELECT 1
              FROM note_chunks c
              WHERE c.note_id = n.id
                AND c.embedding IS NOT NULL
            ) AS has_embeddings
          FROM notes n
        `
      );
      const existingByPath = new Map(
        existingRows.rows.map((row) => [row.path, row] as const)
      );

      let filesChanged = 0;
      let chunksWritten = 0;
      let embeddingsWritten = 0;
      const embeddingWarnings: string[] = [];
      let activeEmbeddingProvider = embeddingProvider;

      for (const note of notes) {
        const existing = existingByPath.get(note.relativePath);
        const hasExistingEmbedding = existing?.has_embeddings ?? false;

        const needsReindex =
          !existing ||
          existing.file_hash !== note.fileHash ||
          existing.ingest_version !== INGEST_VERSION;
        const needsEmbeddingBackfill =
          Boolean(activeEmbeddingProvider) && Boolean(existing) && !hasExistingEmbedding;

        if (!needsReindex && !needsEmbeddingBackfill) {
          continue;
        }

        filesChanged += 1;
        chunksWritten += note.chunks.length;
        const embeddingOutcome = await attachEmbeddings(
          note.chunks,
          activeEmbeddingProvider,
          embeddingWarnings,
          note.relativePath
        );
        const chunksWithEmbeddings = embeddingOutcome.chunks;
        embeddingsWritten += chunksWithEmbeddings.filter((chunk) => chunk.embedding).length;
        if (embeddingOutcome.disableProvider) {
          activeEmbeddingProvider = null;
        }

        await this.upsertNote(client, {
          path: note.relativePath,
          title: note.title,
          sourceMtime: note.mtime,
          ingestVersion: INGEST_VERSION,
          fileHash: note.fileHash,
          frontmatter: note.frontmatter,
          rawMarkdown: note.markdown,
          tags: note.tags,
          chunks: chunksWithEmbeddings
        });
      }

      const seenPaths = notes.map((note) => note.relativePath);
      const deletedResult = await client.query<{ count: string }>(
        `
          WITH deleted AS (
            DELETE FROM notes
            WHERE NOT (path = ANY($1::text[]))
            RETURNING id
          )
          SELECT COUNT(*)::text AS count FROM deleted
        `,
        [seenPaths]
      );

      await this.recordIngestRun(client, {
        status: "completed",
        filesSeen: notes.length,
        filesChanged,
        chunksWritten
      });

      await client.query("COMMIT");

      return {
        filesSeen: notes.length,
        filesChanged,
        filesDeleted: Number(deletedResult.rows[0]?.count ?? "0"),
        chunksWritten,
        embeddingsWritten,
        embeddingProvider: embeddingProvider?.kind ?? null,
        embeddingWarnings
      };
    } catch (error) {
      await client.query("ROLLBACK");
      await this.recordFailedRun(error);
      throw error;
    } finally {
      client.release();
    }
  }

  public async searchNotes(query: string, limit: number): Promise<SearchResultItem[]> {
    const patterns = tokenizeQuery(query).map((token) => `%${escapeLike(token)}%`);
    if (patterns.length === 0) {
      return [];
    }

    const result = await this.pool.query<{
      note_path: string;
      title: string;
      score: string;
      snippet: string;
      heading_path: string;
      tags: string[] | null;
      path_match_count: string;
      title_match_count: string;
      tag_match_count: string;
    }>(
      `
        SELECT
          n.path AS note_path,
          n.title,
          (
            SELECT SUM(
              CASE
                WHEN n.title ILIKE pattern THEN 3
                WHEN c.heading_path ILIKE pattern THEN 2
                WHEN c.content ILIKE pattern THEN 1
                ELSE 0
              END
            )
            FROM unnest($1::text[]) AS pattern
          ) AS score,
          LEFT(c.content, 400) AS snippet,
          c.heading_path,
          COALESCE(ARRAY_AGG(DISTINCT t.tag_name) FILTER (WHERE t.tag_name IS NOT NULL), '{}') AS tags,
          (
            SELECT COUNT(*)
            FROM unnest($1::text[]) AS pattern
            WHERE n.path ILIKE pattern
          ) AS path_match_count,
          (
            SELECT COUNT(*)
            FROM unnest($1::text[]) AS pattern
            WHERE n.title ILIKE pattern
          ) AS title_match_count,
          (
            SELECT COUNT(*)
            FROM unnest($1::text[]) AS pattern
            WHERE EXISTS (
              SELECT 1
              FROM note_tag_map ntm2
              INNER JOIN tags t2 ON t2.id = ntm2.tag_id
              WHERE ntm2.note_id = n.id
                AND t2.tag_name ILIKE REPLACE(pattern, '%', '')
            )
          ) AS tag_match_count
        FROM note_chunks c
        INNER JOIN notes n ON n.id = c.note_id
        LEFT JOIN note_tag_map ntm ON ntm.note_id = n.id
        LEFT JOIN tags t ON t.id = ntm.tag_id
        WHERE EXISTS (
          SELECT 1
          FROM unnest($1::text[]) AS pattern
          WHERE n.title ILIKE pattern
             OR c.heading_path ILIKE pattern
             OR c.content ILIKE pattern
        )
        GROUP BY n.path, n.title, c.content, c.heading_path, n.updated_at, c.chunk_index, n.id
        ORDER BY score DESC, n.updated_at DESC, c.chunk_index ASC
        LIMIT $2
      `,
      [patterns, limit]
    );

    return result.rows.map((row) => ({
      notePath: row.note_path,
      title: row.title,
      score: Number(row.score),
      snippet: row.snippet,
      headingPath: row.heading_path,
      tags: row.tags ?? [],
      matchSource: "keyword",
      debug: {
        lexicalScore: Number(row.score),
        semanticScore: null,
        pathMatchCount: Number(row.path_match_count),
        titleMatchCount: Number(row.title_match_count),
        tagMatchCount: Number(row.tag_match_count)
      }
    }));
  }

  public async searchByEmbedding(
    embedding: number[],
    limit: number
  ): Promise<SearchResultItem[]> {
    const result = await this.pool.query<{
      note_path: string;
      title: string;
      score: string;
      snippet: string;
      heading_path: string;
      tags: string[] | null;
    }>(
      `
        SELECT
          n.path AS note_path,
          n.title,
          GREATEST(0, 1 - (c.embedding <=> $1::vector)) AS score,
          LEFT(c.content, 400) AS snippet,
          c.heading_path,
          COALESCE(ARRAY_AGG(DISTINCT t.tag_name) FILTER (WHERE t.tag_name IS NOT NULL), '{}') AS tags
        FROM note_chunks c
        INNER JOIN notes n ON n.id = c.note_id
        LEFT JOIN note_tag_map ntm ON ntm.note_id = n.id
        LEFT JOIN tags t ON t.id = ntm.tag_id
        WHERE c.embedding IS NOT NULL
          AND LENGTH(
            TRIM(
              REGEXP_REPLACE(
                c.content,
                '!\\[\\[[^\\]]+\\]\\]|!\\[[^\\]]*\\]\\([^)]+\\)|\\[\\[[^\\]]+\\]\\]',
                '',
                'g'
              )
            )
          ) >= 20
        GROUP BY n.path, n.title, c.content, c.heading_path, c.embedding, n.updated_at
        ORDER BY c.embedding <=> $1::vector ASC, n.updated_at DESC
        LIMIT $2
      `,
      [toVectorLiteral(embedding), limit]
    );

    return result.rows.map((row) => ({
      notePath: row.note_path,
      title: row.title,
      score: Number(row.score),
      snippet: row.snippet,
      headingPath: row.heading_path,
      tags: row.tags ?? [],
      matchSource: "semantic",
      debug: {
        lexicalScore: 0,
        semanticScore: Number(row.score),
        pathMatchCount: 0,
        titleMatchCount: 0,
        tagMatchCount: 0
      }
    }));
  }

  public async getNote(path: string): Promise<NoteRecord | null> {
    const result = await this.pool.query<{
      path: string;
      title: string;
      frontmatter: Record<string, unknown>;
      raw_markdown: string;
      source_mtime: string;
      updated_at: string;
    }>(
      `
        SELECT path, title, frontmatter, raw_markdown, source_mtime, updated_at
        FROM notes
        WHERE path = $1
      `,
      [path]
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      path: row.path,
      title: row.title,
      frontmatter: row.frontmatter,
      rawMarkdown: row.raw_markdown,
      sourceMtime: row.source_mtime,
      updatedAt: row.updated_at
    };
  }

  public async listRecentNotes(limit: number): Promise<NoteRecord[]> {
    const result = await this.pool.query<{
      path: string;
      title: string;
      frontmatter: Record<string, unknown>;
      raw_markdown: string;
      source_mtime: string;
      updated_at: string;
    }>(
      `
        SELECT path, title, frontmatter, raw_markdown, source_mtime, updated_at
        FROM notes
        ORDER BY updated_at DESC
        LIMIT $1
      `,
      [limit]
    );

    return result.rows.map((row) => ({
      path: row.path,
      title: row.title,
      frontmatter: row.frontmatter,
      rawMarkdown: row.raw_markdown,
      sourceMtime: row.source_mtime,
      updatedAt: row.updated_at
    }));
  }

  public async findByTag(tag: string, limit: number): Promise<NoteRecord[]> {
    const result = await this.pool.query<{
      path: string;
      title: string;
      frontmatter: Record<string, unknown>;
      raw_markdown: string;
      source_mtime: string;
      updated_at: string;
    }>(
      `
        SELECT DISTINCT n.path, n.title, n.frontmatter, n.raw_markdown, n.source_mtime, n.updated_at
        FROM notes n
        INNER JOIN note_tag_map ntm ON ntm.note_id = n.id
        INNER JOIN tags t ON t.id = ntm.tag_id
        WHERE t.tag_name = $1
        ORDER BY n.updated_at DESC
        LIMIT $2
      `,
      [normalizeTag(tag), limit]
    );

    return result.rows.map((row) => ({
      path: row.path,
      title: row.title,
      frontmatter: row.frontmatter,
      rawMarkdown: row.raw_markdown,
      sourceMtime: row.source_mtime,
      updatedAt: row.updated_at
    }));
  }

  private async upsertNote(client: PoolClient, input: UpsertNoteInput): Promise<void> {
    const noteResult = await client.query<{ id: number }>(
      `
        INSERT INTO notes (path, title, source_mtime, ingest_version, file_hash, frontmatter, raw_markdown)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
        ON CONFLICT (path)
        DO UPDATE SET
          title = EXCLUDED.title,
          source_mtime = EXCLUDED.source_mtime,
          ingest_version = EXCLUDED.ingest_version,
          file_hash = EXCLUDED.file_hash,
          frontmatter = EXCLUDED.frontmatter,
          raw_markdown = EXCLUDED.raw_markdown,
          updated_at = NOW()
        RETURNING id
      `,
      [
        input.path,
        input.title,
        input.sourceMtime,
        input.ingestVersion,
        input.fileHash,
        JSON.stringify(input.frontmatter),
        input.rawMarkdown
      ]
    );

    const noteId = noteResult.rows[0]?.id;
    if (!noteId) {
      throw new Error(`Failed to upsert note: ${input.path}`);
    }

    await client.query("DELETE FROM note_chunks WHERE note_id = $1", [noteId]);
    await client.query("DELETE FROM note_tag_map WHERE note_id = $1", [noteId]);

    for (const chunk of input.chunks) {
      await client.query(
        `
          INSERT INTO note_chunks (note_id, chunk_index, heading_path, content, token_estimate, embedding)
          VALUES ($1, $2, $3, $4, $5, $6::vector)
        `,
        [
          noteId,
          chunk.chunkIndex,
          chunk.headingPath,
          chunk.content,
          chunk.tokenEstimate,
          chunk.embedding ? toVectorLiteral(chunk.embedding) : null
        ]
      );
    }

    for (const tag of input.tags) {
      const tagResult = await client.query<{ id: number }>(
        `
          INSERT INTO tags (tag_name)
          VALUES ($1)
          ON CONFLICT (tag_name)
          DO UPDATE SET tag_name = EXCLUDED.tag_name
          RETURNING id
        `,
        [normalizeTag(tag)]
      );

      const tagId = tagResult.rows[0]?.id;
      if (!tagId) {
        throw new Error(`Failed to upsert tag: ${tag}`);
      }

      await client.query(
        `
          INSERT INTO note_tag_map (note_id, tag_id)
          VALUES ($1, $2)
          ON CONFLICT (note_id, tag_id) DO NOTHING
        `,
        [noteId, tagId]
      );
    }
  }

  private async recordIngestRun(
    client: PoolClient,
    input: {
      status: string;
      filesSeen: number;
      filesChanged: number;
      chunksWritten: number;
    }
  ): Promise<void> {
    await client.query(
      `
        INSERT INTO ingest_runs (status, finished_at, files_seen, files_changed, chunks_written)
        VALUES ($1, NOW(), $2, $3, $4)
      `,
      [input.status, input.filesSeen, input.filesChanged, input.chunksWritten]
    );
  }

  private async recordFailedRun(error: unknown): Promise<void> {
    await this.pool.query(
      `
        INSERT INTO ingest_runs (status, finished_at, error_message)
        VALUES ('failed', NOW(), $1)
      `,
      [error instanceof Error ? error.message : String(error)]
    );
  }
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#/, "").toLowerCase();
}

function escapeLike(input: string): string {
  return input.replace(/[%_]/g, "\\$&");
}

function tokenizeQuery(input: string): string[] {
  return input
    .trim()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

async function attachEmbeddings(
  chunks: Array<{
    chunkIndex: number;
    headingPath: string;
    content: string;
    tokenEstimate: number;
  }>,
  embeddingProvider: EmbeddingProvider | null,
  warnings: string[],
  notePath: string
): Promise<{
  chunks: UpsertNoteChunkInput[];
  disableProvider: boolean;
}> {
  if (!embeddingProvider || chunks.length === 0) {
    return {
      chunks: chunks.map((chunk) => ({
        ...chunk,
        embedding: null
      })),
      disableProvider: false
    };
  }

  try {
    const result = await embeddingProvider.embed(chunks.map((chunk) => chunk.content));

    if (result.vectors.length !== chunks.length) {
      throw new Error(
        `Embedding count mismatch for ${notePath}: expected ${chunks.length}, got ${result.vectors.length}`
      );
    }

    return {
      chunks: chunks.map((chunk, index) => ({
        ...chunk,
        embedding: result.vectors[index] ?? null
      })),
      disableProvider: false
    };
  } catch (error) {
    warnings.push(
      `${notePath}: ${error instanceof Error ? error.message : String(error)}`
    );

    return {
      chunks: chunks.map((chunk) => ({
        ...chunk,
        embedding: null
      })),
      disableProvider: true
    };
  }
}
