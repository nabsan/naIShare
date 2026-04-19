# naIShare

`naIShare` は、Obsidian のノートと Codex 互換ツールをつなぐローカルファーストの知識ブリッジです。

正本は常に Obsidian に置き、`naIShare` は設定された vault パスから Markdown ノートを読み取り、PostgreSQL + `pgvector` にインデックスし、MCP サーバとして安定した JSON 形式の検索ツールを公開します。

## できること

- Obsidian を唯一の正本として維持する
- ノートをローカルの PostgreSQL + `pgvector` にインデックスする
- embedding provider を設定で切り替える
- MCP 経由で読み取り専用の検索ツールを使う
- 通常運用では差分 ingest で軽く更新する

## 現在の実装状態

現時点で以下に対応しています。

- 単一 package の TypeScript 構成
- Docker ベースの PostgreSQL + `pgvector`
- `db/data` による PostgreSQL 永続化
- ノート、チャンク、タグの PostgreSQL 取り込み
- OpenAI 互換または Ollama 互換の embedding provider
- キーワード検索、semantic 検索、hybrid 検索
- `npm.cmd run search -- ...` による単発 CLI 検索
- MCP ツール:
  - `search_notes`
  - `get_note`
  - `list_recent_notes`
  - `find_by_tag`
  - `related_notes`
- Windows 向け PowerShell スケジュール ingest スクリプト

## リポジトリ構成

- `src/config`: 環境変数と runtime 設定
- `src/db`: PostgreSQL クライアント、bootstrap、repository
- `src/embeddings`: embedding provider 抽象化と実装
- `src/ingest`: Obsidian 走査、frontmatter 解析、chunking、ingest
- `src/search`: 検索とランキング処理
- `src/mcp`: MCP サーバと安定 JSON response
- `db/init`: 初期 SQL
- `db/data`: PostgreSQL 永続データ
- `ops`: 運用スクリプト
- `docs`: 設計・運用ドキュメント

## 前提条件

- Windows 11
- Node.js 20 以上
- Docker Desktop
- Obsidian vault のパス
  デフォルトは `F:\tools\obsidian`
- 任意:
  - Ollama
  - OpenAI API key

## 設定

`.env.example` を `.env` にコピーします。

```powershell
Copy-Item .env.example .env
```

重要な設定項目:

- `NAISHARE_OBSIDIAN_ROOT`
- `NAISHARE_DB_PORT`
- `NAISHARE_DB_NAME`
- `NAISHARE_DB_USER`
- `NAISHARE_DB_PASSWORD`
- `NAISHARE_EMBEDDING_PROVIDER`

### 現在の推奨デフォルト

- Obsidian root: `F:\tools\obsidian`
- PostgreSQL host port: `5433`
- Embedding provider: `ollama`

### Embedding Provider の切り替え

Ollama を使う場合:

```env
NAISHARE_EMBEDDING_PROVIDER=ollama
NAISHARE_OLLAMA_BASE_URL=http://127.0.0.1:11434
NAISHARE_OLLAMA_EMBEDDING_MODEL=nomic-embed-text
```

OpenAI 互換 embeddings を使う場合:

```env
NAISHARE_EMBEDDING_PROVIDER=openai
NAISHARE_OPENAI_BASE_URL=https://api.openai.com/v1
NAISHARE_OPENAI_API_KEY=your_openai_api_key_here
NAISHARE_OPENAI_EMBEDDING_MODEL=text-embedding-3-small
```

既にデータが入っている状態で provider を切り替えた場合は、保存済み embedding と検索時 embedding の整合を取るために `ingest` を再実行するのがおすすめです。

## セットアップ

### 1. 依存関係を入れる

```powershell
npm.cmd install
```

### 2. PostgreSQL を起動する

現在の推奨 DB は、共通 Docker 環境の次の compose です。

- `S:\tools\codex\dev-env\pgvector`

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env up -d
```

状態確認:

```powershell
docker compose --env-file ..\.env ps
```

期待するコンテナ名は `pgvector01` です。ホスト側からは `127.0.0.1:5433` で接続します。

現在の想定 DB:

```text
database: nabvecdb
user: nabvecdbadmin
```

### 3. 設定を確認する

```powershell
npm.cmd run config:print
```

確認ポイント:

- Obsidian パスが正しいか
- DB の host / port が正しいか
- `ssl` が意図せず `true` になっていないか
- embedding provider が期待どおりか

### 4. ingest を実行する

```powershell
npm.cmd run ingest
```

出力でよく見る項目:

- `filesSeen`
- `filesChanged`
- `filesDeleted`
- `chunksWritten`
- `embeddingsWritten`
- `embeddingWarnings`

## 差分 ingest の仕組み

`naIShare` は毎回すべてを書き直すわけではありません。

主に以下を見て判定します。

- 新しいノートパスか
- ファイルハッシュが変わったか
- `ingest_version` が変わったか

通常運用では:

- 変わっていないノートはスキップ
- 変わったノートだけ再取り込み
- 削除されたノートは DB から削除

粒度としては:

- vault 全体では差分 ingest
- 変更された1ノートの中では再 chunk 化してまとめて入れ直し

## MCP サーバの起動

```powershell
npm.cmd run mcp
```

これで `stdio` ベースのローカル MCP サーバが起動します。

## CLI 検索

ターミナルからすぐ検索したい場合は、単発 CLI の `search` を使います。

```powershell
cd S:\tools\codex\naIShare
npm.cmd run search -- github ssh --topK 5
```

JSON で出したい場合:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

debug 情報も見たい場合:

```powershell
npm.cmd run search -- github ssh --topK 5 --debug
```

このコマンドは MCP サーバを起動しません。短命の Node.js CLI プロセスとして起動し、PostgreSQL に接続し、必要なら検索語を embedding し、hybrid 検索を実行し、結果を表示して終了します。

検索語から作られた query vector は検索時だけ `pgvector` に渡されます。検索語の embedding 自体は DB に保存されません。

検索対象:

- `notes.title`
- `note_chunks.heading_path`
- `note_chunks.content`
- semantic 検索用の `note_chunks.embedding`

## Codex への MCP 接続

Codex desktop の MCP 設定は次のファイルにあります。

- `%USERPROFILE%\.codex\config.toml`

ここに次のブロックを追加します。

```toml
[windows]
sandbox = "elevated"

[mcp_servers.naIShare]
command = "C:\\Windows\\System32\\cmd.exe"
args = ["/c", "npm.cmd", "run", "mcp"]
cwd = "S:\\tools\\codex\\naIShare"
```

編集後の手順:

1. 保存する
2. Codex desktop を再起動する
3. 新しい会話を開く

試し方:

- `Use naIShare search_notes to search for postgres`
- `Use naIShare MCP to show recent notes`

## 検索テスト方法

### A. CLI hybrid 検索テスト

```powershell
cd S:\tools\codex\naIShare
npm.cmd run search -- github ssh --topK 5 --json
```

期待する動き:

- TypeScript を build する
- 現在の `.env` を読む
- `127.0.0.1:5433` の PostgreSQL に接続する
- Ollama が設定されていれば検索語を embedding する
- keyword / semantic / hybrid の検索結果を返す

### B. DB 件数確認

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT (SELECT COUNT(*) FROM notes) AS notes, (SELECT COUNT(*) FROM note_chunks) AS chunks, (SELECT COUNT(*) FROM note_chunks WHERE embedding IS NOT NULL) AS embedded_chunks, (SELECT COUNT(*) FROM tags) AS tags;"
```

### C. DB 直接キーワード検索

```powershell
docker exec pgvector01 psql -U nabvecdbadmin -d nabvecdb -c "SELECT n.path, n.title, c.heading_path, LEFT(c.content, 180) AS snippet FROM note_chunks c JOIN notes n ON n.id = c.note_id WHERE n.title ILIKE '%github%' OR c.heading_path ILIKE '%github%' OR c.content ILIKE '%github%' ORDER BY n.updated_at DESC, c.chunk_index ASC LIMIT 5;"
```

### D. 最近のノート一覧テスト

先に build します。

```powershell
npm.cmd run build
```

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

### E. `search_notes` 相当の検索テスト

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

### F. `related_notes` 相当の semantic テスト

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

## 日常運用

通常の流れ:

1. Obsidian にノートを書く
2. スケジュール ingest で PostgreSQL を更新する
3. Codex から MCP 経由で検索・参照する

手動で今すぐ更新したい場合:

```powershell
npm.cmd run ingest
```

## スケジューリング

両方使う運用を前提にしていますが、役割を分けるのがおすすめです。

### Windows Task Scheduler

実行担当の主系としておすすめです。

- Codex を閉じていても確実に動く
- 実際の ingest 実行に向いている
- おすすめ周期は `3時間ごと`

使うスクリプト:

- [run-ingest.ps1](S:\tools\codex\naIShare\ops\run-ingest.ps1)

手動試験:

```powershell
powershell -ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"
```

このスクリプトは:

- プロジェクトフォルダへ移動
- `data/logs` へログを書き込み
- `data/runtime` にロックファイルを置く
- `npm.cmd run ingest` を実行

#### Task Scheduler 登録方法

GUI で入れる場合:

- Program/script:
  `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`
- Add arguments:
  `-ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"`
- Start in:
  `S:\tools\codex\naIShare`

おすすめ trigger:

- `3時間ごと`

CLI で登録する場合:

```powershell
schtasks /Create /TN "naIShare Ingest" /SC HOURLY /MO 3 /TR "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -ExecutionPolicy Bypass -File \"S:\tools\codex\naIShare\ops\run-ingest.ps1\"" /F
```

### Codex Automation

Codex 側は ingest の主系ではなく、確認・要約レイヤとして使うのがおすすめです。

役割:

- `data/logs` を確認する
- 直近 ingest の結果を要約する
- 失敗や異常値を見つける
- 必要なら手動再実行を提案する

おすすめ周期:

- 毎日 9:00

automation prompt 例:

```text
Inspect the latest naIShare ingest logs in S:\tools\codex\naIShare\data\logs, summarize the most recent successful ingest, and report any failures, missing logs, or suspicious results such as filesChanged unexpectedly dropping to 0 for several runs. Mention whether a manual re-run is recommended.
```

## 永続化

PostgreSQL の実データは、共通 Docker 環境側に永続化されています。

- `S:\tools\codex\dev-env\pgvector\db\data`

このため:

- `docker compose down` では DB の中身は消えません
- vector index と stored embeddings はコンテナ再起動後も残ります

## よく使うコマンド

依存関係インストール:

```powershell
npm.cmd install
```

PostgreSQL 起動:

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env up -d
```

PostgreSQL 停止:

```powershell
cd S:\tools\codex\dev-env\pgvector
docker compose --env-file ..\.env down
```

PostgreSQL ログ確認:

```powershell
docker logs pgvector01
```

有効設定表示:

```powershell
npm.cmd run config:print
```

ingest 実行:

```powershell
npm.cmd run ingest
```

CLI 検索:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

MCP 起動:

```powershell
npm.cmd run mcp
```

## 検証ログ

### 2026-04-19

Docker Desktop 更新後に作り直した `dev-env` 側の PostgreSQL に対して、naIShare の動作確認を実施しました。

確認済み:

- PostgreSQL container: `pgvector01`
- host 接続: `127.0.0.1:5433`
- database: `nabvecdb`
- user: `nabvecdbadmin`
- extension: `vector`
- tables: `ingest_runs`, `note_chunks`, `note_tag_map`, `notes`, `tags`
- Ollama model: `nomic-embed-text:latest`

ingest 実行:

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

検索 CLI 試験:

```powershell
npm.cmd run search -- github ssh --topK 5 --json
```

`note_chunks` 本文と保存済み embedding を使った hybrid 検索が動作することを確認しました。

## 運用メモ

- 正本は常に Obsidian
- PostgreSQL は検索用 index / cache
- embedding provider の切り替えは可能だが、切替後は再 ingest 推奨
- `get_note`, `list_recent_notes`, `find_by_tag` は検索時 embedding を必須としない
- semantic / hybrid 検索は検索時に provider を使うことがある

## 関連ドキュメント

- [architecture.md](S:\tools\codex\naIShare\docs\architecture.md)
- [operations.md](S:\tools\codex\naIShare\docs\operations.md)
- [run-ingest.ps1](S:\tools\codex\naIShare\ops\run-ingest.ps1)
