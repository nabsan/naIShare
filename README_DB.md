# naIShare DB メモ

naIShare は Obsidian の Markdown を PostgreSQL + `pgvector` に取り込み、検索用 index / cache として使います。

現在の DB は `naIShare` リポジトリ内の compose ではなく、共通 Docker 環境の `dev-env` 側を使います。

```text
S:\tools\codex\dev-env\pgvector
```

## 接続情報

アプリ側 `.env` の想定値:

```text
NAISHARE_DB_HOST=127.0.0.1
NAISHARE_DB_PORT=5433
NAISHARE_DB_NAME=nabvecdb
NAISHARE_DB_USER=nabvecdbadmin
NAISHARE_DB_SSL=false
```

Docker container:

```text
pgvector01
```

ホスト側アプリからは `127.0.0.1:5433` に接続します。

Docker network 内のサービスからは `pgvector01:5432` に接続します。

## DB 起動

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env up -d
```

状態確認:

```powershell
docker compose --env-file ..\.env ps
docker logs pgvector01
```

## DB 初期化

初期化 SQL / script は `dev-env` 側にあります。

```text
S:\tools\codex\dev-env\pgvector\db\init
```

主なファイル:

```text
000_create_flowise_db.sh
001_extensions.sql
002_schema.sql
```

naIShare 側で使う schema:

```text
notes
note_chunks
tags
note_tag_map
ingest_runs
```

`001_extensions.sql` で `vector` extension を作成します。

`002_schema.sql` で naIShare 用の tables を作成します。

## DB 接続確認

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT current_database(), current_user;"
```

pgvector extension 確認:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT extname FROM pg_extension WHERE extname = 'vector';"
```

table 確認:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name;"
```

## ingest

```powershell
cd S:\tools\codex\naIShare
npm.cmd run ingest
```

ingest は以下を行います。

- Obsidian vault を scan
- Markdown を note と chunk に分割
- `notes` / `note_chunks` / `tags` に保存
- configured provider で chunk embedding を作成
- embedding を `note_chunks.embedding` に保存
- 実行結果を `ingest_runs` に記録

## 件数確認

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT (SELECT COUNT(*) FROM notes) AS notes, (SELECT COUNT(*) FROM note_chunks) AS chunks, (SELECT COUNT(*) FROM note_chunks WHERE embedding IS NOT NULL) AS embedded_chunks, (SELECT COUNT(*) FROM tags) AS tags;"
```

最新 ingest run:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT id, status, files_seen, files_changed, chunks_written, error_message FROM ingest_runs ORDER BY id DESC LIMIT 3;"
```

## 検索 CLI

単発検索:

```powershell
cd S:\tools\codex\naIShare
npm.cmd run search -- github ssh --topK 5
```

JSON 出力:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

debug 付き:

```powershell
npm.cmd run search -- github ssh --topK 5 --debug
```

`npm.cmd run search` は MCP サーバを起動しません。

動き:

```text
CLI 起動
  -> .env 読み込み
  -> DB 接続
  -> 検索語を Ollama/OpenAI で embedding
  -> note_chunks.embedding と pgvector 類似検索
  -> title / heading / content の keyword 検索
  -> 結果を merge / rerank
  -> DB 接続を閉じて終了
```

検索語から作られる query vector は検索時だけ DB に渡されます。検索語 embedding は DB に保存されません。

## DB 直接検索

本文 chunk まで含む keyword 検索:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT n.path, n.title, c.heading_path, LEFT(c.content, 180) AS snippet FROM note_chunks c JOIN notes n ON n.id = c.note_id WHERE n.title ILIKE '%github%' OR c.heading_path ILIKE '%github%' OR c.content ILIKE '%github%' ORDER BY n.updated_at DESC, c.chunk_index ASC LIMIT 5;"
```

タグ一覧:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT tag_name, COUNT(*) FROM tags t JOIN note_tag_map m ON m.tag_id=t.id GROUP BY tag_name ORDER BY COUNT(*) DESC, tag_name LIMIT 20;"
```

タグ検索:

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT n.path, n.title FROM notes n JOIN note_tag_map m ON m.note_id = n.id JOIN tags t ON t.id = m.tag_id WHERE t.tag_name = 'git' ORDER BY n.updated_at DESC;"
```

## MCP との違い

CLI 検索:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

- MCP サーバは起動しない
- その場限りの Node.js process が検索して終了する
- terminal での確認やスクリプトに向いている

MCP サーバ:

```powershell
npm.cmd run mcp
```

- `stdio` transport の MCP server を起動する
- MCP client から `search_notes`, `get_note`, `related_notes` などを呼ぶ
- client が終了するまで待ち受ける

## 2026-04-19 検証結果

Docker Desktop 更新後に作り直した `dev-env` DB に対して、naIShare を試験しました。

確認済み:

```text
current_database: nabvecdb
current_user: nabvecdbadmin
extension: vector
tables: ingest_runs, note_chunks, note_tag_map, notes, tags
Ollama model: nomic-embed-text:latest
```

実行:

```powershell
npm.cmd run ingest
```

結果:

```text
filesSeen: 108
filesChanged: 108
filesDeleted: 0
chunksWritten: 6971
embeddingsWritten: 6971
embeddingProvider: ollama
status: persisted_with_embeddings
```

DB 件数:

```text
notes: 108
chunks: 6971
embedded_chunks: 6971
tags: 26
```

検索試験:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

`note_chunks.content` と `note_chunks.embedding` を使った hybrid 検索が動作することを確認しました。
