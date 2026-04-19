# naIShare Architecture

## Intent

`naIShare` is a local-first knowledge bridge that lets Codex-accessible tooling retrieve information from an Obsidian vault without changing the vault's role as the source of truth.

## Core Principles

- Obsidian is always the canonical store.
- PostgreSQL is an index and retrieval cache, not the source of truth.
- The first release is read-only.
- Configuration, not code edits, should control local path and provider switching.
- MCP responses should remain stable JSON even if the internals evolve.

## Proposed Runtime Flow

1. A scan job reads Markdown files from the configured Obsidian root.
2. Files are normalized and split into chunks with metadata.
3. Chunks are embedded through the configured provider.
4. Notes and chunks are stored in PostgreSQL with `pgvector`.
5. The MCP server exposes retrieval tools backed by the database.

## Packaging Strategy

The repository stays a single package to reduce setup drift:

- one `package.json`
- one TypeScript build
- one Docker Compose file
- modular separation under `src/`

This keeps operational simplicity while still preserving clear module boundaries.

## Source Modules

### `src/config`

Loads and validates environment variables, resolves defaults, and produces the runtime config object used across the app.

### `src/db`

Contains the PostgreSQL client factory, schema bootstrap helpers, and shared SQL identifiers.

### `src/ingest`

Owns vault scanning, Markdown parsing, chunking, change detection, and future ingest orchestration.

### `src/embeddings`

Defines the provider abstraction and provider-specific clients for OpenAI-compatible and Ollama-compatible embeddings.

### `src/search`

Owns retrieval orchestration, ranking, and stable application-level search results.

### `src/mcp`

Defines MCP tool registration and wraps every response in a stable JSON envelope.

## Database Shape

### `notes`

One row per source Markdown file.

- path
- title
- frontmatter metadata
- file hash
- timestamps

### `note_chunks`

One row per retrieval chunk.

- note id
- chunk index
- heading path
- text
- token estimate
- embedding vector

### `tags`

Normalized tag values extracted from frontmatter or inline tags.

### `note_tag_map`

Join table connecting notes and tags.

### `ingest_runs`

Tracks ingest execution status and counts for observability.

## Stable MCP Response Envelope

Every tool should return JSON shaped like:

```json
{
  "ok": true,
  "tool": "search_notes",
  "version": "2026-03-28",
  "data": {},
  "error": null
}
```

If a tool fails:

```json
{
  "ok": false,
  "tool": "search_notes",
  "version": "2026-03-28",
  "data": null,
  "error": {
    "code": "NOT_IMPLEMENTED",
    "message": "Tool handler is not implemented yet."
  }
}
```

## Initial Tool Set

- `search_notes`
- `get_note`
- `list_recent_notes`
- `find_by_tag`
- `related_notes`

## Deferred Items

- Write-back into Obsidian
- File watching daemon
- Re-ranking from usage history
- UI or dashboard
- Multi-vault ingestion

