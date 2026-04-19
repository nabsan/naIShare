# naIShare

`naIShare` is a local-first bridge between your Obsidian vault and Codex-compatible tools.

The source of truth stays in Obsidian. `naIShare` reads Markdown notes from a configurable vault path, indexes them into PostgreSQL with `pgvector`, and exposes stable JSON tools through an MCP server.

## What It Does

- Keeps Obsidian as the only source of truth.
- Indexes notes into local PostgreSQL + `pgvector`.
- Supports configurable embedding providers.
- Exposes read-only retrieval tools through MCP.
- Supports differential ingest for normal daily operation.

## Current State

The current implementation already supports:

- single-package TypeScript project structure
- Docker-based PostgreSQL + `pgvector`
- persistent PostgreSQL storage through `db/data`
- note, chunk, and tag ingest into PostgreSQL
- OpenAI-compatible or Ollama-compatible embedding providers
- keyword, semantic, and hybrid note search
- one-shot CLI search through `npm.cmd run search -- ...`
- MCP tools for:
  - `search_notes`
  - `get_note`
  - `list_recent_notes`
  - `find_by_tag`
  - `related_notes`
- PowerShell-based scheduled ingest helper for Windows

## Repository Layout

- `src/config`: environment loading and runtime config
- `src/db`: PostgreSQL client, bootstrap, and repository code
- `src/embeddings`: embedding provider abstraction and implementations
- `src/ingest`: Obsidian scan, frontmatter parsing, chunking, and ingest flow
- `src/search`: retrieval and ranking logic
- `src/mcp`: MCP server and stable JSON response envelopes
- `db/init`: initial SQL bootstrap
- `db/data`: persistent PostgreSQL data directory
- `ops`: operational scripts, including scheduled ingest
- `docs`: architecture and operations notes

## Requirements

- Windows 11
- Node.js 20+
- Docker Desktop
- Obsidian vault path, defaulting to `F:\tools\obsidian`
- Optional:
  - Ollama for local embeddings
  - OpenAI API key for OpenAI embeddings

## Configuration

Copy `.env.example` to `.env`.

```powershell
Copy-Item .env.example .env
```

Important settings:

- `NAISHARE_OBSIDIAN_ROOT`
- `NAISHARE_DB_PORT`
- `NAISHARE_DB_NAME`
- `NAISHARE_DB_USER`
- `NAISHARE_DB_PASSWORD`
- `NAISHARE_EMBEDDING_PROVIDER`

### Current Recommended Defaults

- Obsidian root: `F:\tools\obsidian`
- PostgreSQL host port: `5433`
- Embedding provider: `ollama`

### Switching Embedding Providers

Use `ollama`:

```env
NAISHARE_EMBEDDING_PROVIDER=ollama
NAISHARE_OLLAMA_BASE_URL=http://127.0.0.1:11434
NAISHARE_OLLAMA_EMBEDDING_MODEL=nomic-embed-text
```

Use OpenAI-compatible embeddings:

```env
NAISHARE_EMBEDDING_PROVIDER=openai
NAISHARE_OPENAI_BASE_URL=https://api.openai.com/v1
NAISHARE_OPENAI_API_KEY=your_openai_api_key_here
NAISHARE_OPENAI_EMBEDDING_MODEL=text-embedding-3-small
```

If you switch providers after data already exists, run `ingest` again so stored note embeddings and query embeddings stay aligned.

## Setup

### 1. Install Dependencies

```powershell
npm.cmd install
```

### 2. Start PostgreSQL

The current recommended database is the shared local Docker environment in:

- `S:\tools\codex\dev-env\pgvector`

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env up -d
```

Check status:

```powershell
docker compose --env-file ..\.env ps
```

The expected container is `pgvector01`, listening on host port `5433`.

The naIShare app connects from the Windows host through:

```text
127.0.0.1:5433
```

The current database settings are expected to point at:

```text
database: nabvecdb
user: nabvecdbadmin
```

### 3. Verify Configuration

```powershell
npm.cmd run config:print
```

Confirm:

- the Obsidian path is correct
- the database host and port are correct
- `ssl` is `false` unless you intentionally use SSL
- the embedding provider is what you expect

### 4. Run Ingest

```powershell
npm.cmd run ingest
```

Typical output includes:

- `filesSeen`
- `filesChanged`
- `filesDeleted`
- `chunksWritten`
- `embeddingsWritten`
- `embeddingWarnings`

## How Differential Ingest Works

`naIShare` does not rewrite everything on every run.

It checks:

- whether a note path is new
- whether the file hash changed
- whether the ingest logic version changed

Normal daily behavior:

- unchanged notes are skipped
- changed notes are reindexed
- deleted notes are removed from the database

Note-level behavior:

- differential ingest happens at the file level
- a changed note is re-chunked and re-written as a whole

## Starting the MCP Server

Run:

```powershell
npm.cmd run mcp
```

This starts the local MCP server over `stdio`.

## CLI Search

For quick terminal checks, use the one-shot CLI search command:

```powershell
cd S:\tools\codex\naIShare
npm.cmd run search -- github ssh --topK 5
```

JSON output:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

Debug output:

```powershell
npm.cmd run search -- github ssh --topK 5 --debug
```

This command does not start the MCP server. It starts a short-lived Node.js CLI process, connects to PostgreSQL, embeds the query text through the configured provider when available, runs hybrid search, prints the result, closes the database pool, and exits.

The query text from CLI arguments is embedded at query time and passed to `pgvector` as a search vector. The query vector is not stored in the database.

Search covers:

- `notes.title`
- `note_chunks.heading_path`
- `note_chunks.content`
- stored `note_chunks.embedding` for semantic search

## Connecting MCP to Codex

Codex desktop reads MCP configuration from:

- `%USERPROFILE%\.codex\config.toml`

Add a block like this:

```toml
[windows]
sandbox = "elevated"

[mcp_servers.naIShare]
command = "C:\\Windows\\System32\\cmd.exe"
args = ["/c", "npm.cmd", "run", "mcp"]
cwd = "S:\\tools\\codex\\naIShare"
```

After editing:

1. save the file
2. restart Codex desktop
3. start a new conversation

Example prompts:

- `Use naIShare search_notes to search for postgres`
- `Use naIShare MCP to show recent notes`

## Search Test Methods

### A. CLI Hybrid Search Test

Run:

```powershell
cd S:\tools\codex\naIShare
npm.cmd run search -- github ssh --topK 5 --json
```

Expected behavior:

- builds TypeScript
- uses the current `.env`
- connects to `127.0.0.1:5433`
- embeds the query through Ollama when configured
- returns keyword, semantic, or hybrid results

### B. Direct DB Count Test

Run:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT (SELECT COUNT(*) FROM notes) AS notes, (SELECT COUNT(*) FROM note_chunks) AS chunks, (SELECT COUNT(*) FROM note_chunks WHERE embedding IS NOT NULL) AS embedded_chunks, (SELECT COUNT(*) FROM tags) AS tags;"
```

### C. Direct DB Keyword Test

Run:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT n.path, n.title, c.heading_path, LEFT(c.content, 180) AS snippet FROM note_chunks c JOIN notes n ON n.id = c.note_id WHERE n.title ILIKE '%github%' OR c.heading_path ILIKE '%github%' OR c.content ILIKE '%github%' ORDER BY n.updated_at DESC, c.chunk_index ASC LIMIT 5;"
```

### D. Recent Notes Test

Build first:

```powershell
npm.cmd run build
```

Run:

```powershell
@'
import { loadAppConfig } from './dist/config/env.js';
import { createDbPool } from './dist/db/client.js';
import { NotesRepository } from './dist/db/notes-repository.js';

const config = loadAppConfig();
const pool = createDbPool(config);
const repo = new NotesRepository(pool);
const items = await repo.listRecentNotes(10);
console.log(JSON.stringify(items.map((n) => ({
  path: n.path,
  title: n.title,
  updatedAt: n.updatedAt,
  sourceMtime: n.sourceMtime
})), null, 2));
await pool.end();
'@ | node --input-type=module
```

### E. SearchService Test

Run:

```powershell
@'
import { loadAppConfig } from './dist/config/env.js';
import { createDbPool } from './dist/db/client.js';
import { NotesRepository } from './dist/db/notes-repository.js';
import { createEmbeddingProvider, isEmbeddingProviderConfigured } from './dist/embeddings/provider.js';
import { SearchService } from './dist/search/service.js';

const config = loadAppConfig();
const pool = createDbPool(config);
const repo = new NotesRepository(pool);
const provider = isEmbeddingProviderConfigured(config) ? await createEmbeddingProvider(config) : null;
const search = new SearchService(repo, provider);
const results = await search.searchNotes('postgres', 8);
console.log(JSON.stringify(results, null, 2));
await pool.end();
'@ | node --input-type=module
```

### F. Semantic Related Notes Test

Run:

```powershell
@'
import { loadAppConfig } from './dist/config/env.js';
import { createDbPool } from './dist/db/client.js';
import { NotesRepository } from './dist/db/notes-repository.js';
import { createEmbeddingProvider, isEmbeddingProviderConfigured } from './dist/embeddings/provider.js';
import { SearchService } from './dist/search/service.js';

const config = loadAppConfig();
const pool = createDbPool(config);
const repo = new NotesRepository(pool);
const provider = isEmbeddingProviderConfigured(config) ? await createEmbeddingProvider(config) : null;
const search = new SearchService(repo, provider);
const results = await search.relatedNotes('postgres vector database on local machine', 5);
console.log(JSON.stringify(results, null, 2));
await pool.end();
'@ | node --input-type=module
```

## Daily Operation

Normal workflow:

1. keep writing notes in Obsidian
2. let scheduled ingest refresh PostgreSQL
3. use Codex through MCP to search or retrieve notes

Manual refresh:

```powershell
npm.cmd run ingest
```

## Scheduling

Use both schedulers, but give them different roles.

### Windows Task Scheduler

Recommended as the primary execution layer.

- reliable even when Codex is closed
- best for actual ingest execution
- recommended cadence: every 3 hours

Use:

- [run-ingest.ps1](S:\tools\codex\naIShare\ops\run-ingest.ps1)

Manual test:

```powershell
powershell -ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"
```

The script:

- moves into the project directory
- writes logs under `data/logs`
- uses a lock file under `data/runtime`
- runs `npm.cmd run ingest`

#### Task Scheduler Registration

GUI settings:

- Program/script:
  `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`
- Add arguments:
  `-ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"`
- Start in:
  `S:\tools\codex\naIShare`

Recommended trigger:

- repeat every `3 hours`

Command-line registration:

```powershell
schtasks /Create /TN "naIShare Ingest" /SC HOURLY /MO 3 /TR "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -ExecutionPolicy Bypass -File \"S:\tools\codex\naIShare\ops\run-ingest.ps1\"" /F
```

### Codex Automation

Recommended as the review and reporting layer, not the main ingest engine.

Suggested role:

- inspect `data/logs`
- summarize the latest ingest
- report failures or suspicious runs
- recommend a manual rerun if needed

Recommended cadence:

- daily at 9:00 AM local time

Suggested automation prompt:

```text
Inspect the latest naIShare ingest logs in S:\tools\codex\naIShare\data\logs, summarize the most recent successful ingest, and report any failures, missing logs, or suspicious results such as filesChanged unexpectedly dropping to 0 for several runs. Mention whether a manual re-run is recommended.
```

## Persistence

PostgreSQL data is persisted by the shared Docker environment:

- `S:\tools\codex\dev-env\pgvector\db\data`

This means:

- `docker compose down` does not remove the database contents
- the vector index and stored embeddings remain across container restarts

## Useful Commands

Install dependencies:

```powershell
npm.cmd install
```

Start PostgreSQL:

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env up -d
```

Stop PostgreSQL:

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env down
```

Show PostgreSQL logs:

```powershell
docker logs pgvector01
```

Print effective config:

```powershell
npm.cmd run config:print
```

Run ingest:

```powershell
npm.cmd run ingest
```

Run CLI search:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

Start MCP:

```powershell
npm.cmd run mcp
```

## Verification Log

### 2026-04-19

After recreating the local Docker database in `dev-env`, naIShare was tested against the new PostgreSQL instance.

Verified:

- PostgreSQL container: `pgvector01`
- host connection: `127.0.0.1:5433`
- database: `nabvecdb`
- user: `nabvecdbadmin`
- extension: `vector`
- tables: `ingest_runs`, `note_chunks`, `note_tag_map`, `notes`, `tags`
- Ollama model available: `nomic-embed-text:latest`

Ingest command:

```powershell
npm.cmd run ingest
```

Observed ingest result:

```text
filesSeen: 108
filesChanged: 108
filesDeleted: 0
chunksWritten: 6971
embeddingsWritten: 6971
embeddingProvider: ollama
status: persisted_with_embeddings
```

Database counts after ingest:

```text
notes: 108
chunks: 6971
embedded_chunks: 6971
tags: 26
```

Search command tested:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

The search returned hybrid results from `note_chunks` and stored embeddings.

## Operational Notes

- Obsidian is always the source of truth.
- PostgreSQL is an index and retrieval cache.
- Switching embedding providers is supported, but re-ingest is recommended after switching.
- `get_note`, `list_recent_notes`, and `find_by_tag` do not require query-time embeddings.
- semantic and hybrid retrieval may use the configured embedding provider at query time.

## Related Docs

- [architecture.md](S:\tools\codex\naIShare\docs\architecture.md)
- [operations.md](S:\tools\codex\naIShare\docs\operations.md)
- [run-ingest.ps1](S:\tools\codex\naIShare\ops\run-ingest.ps1)
