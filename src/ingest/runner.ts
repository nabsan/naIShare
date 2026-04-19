import type { AppConfig } from "../config/types.js";
import { ensureDatabaseReady } from "../db/bootstrap.js";
import { createDbPool } from "../db/client.js";
import { NotesRepository } from "../db/notes-repository.js";
import { createEmbeddingProvider, isEmbeddingProviderConfigured } from "../embeddings/provider.js";
import { scanVault } from "./obsidian-source.js";

export async function runIngestCommand(config: AppConfig): Promise<void> {
  const notes = await scanVault(config.obsidianRoot);
  const pool = createDbPool(config);
  await ensureDatabaseReady(pool, config);
  const repository = new NotesRepository(pool);
  const embeddingProvider = isEmbeddingProviderConfigured(config)
    ? await createEmbeddingProvider(config)
    : null;
  const persistStats = await repository.persistVault(notes, embeddingProvider);
  await pool.end();

  console.log(
    JSON.stringify(
      {
        ok: true,
        command: "ingest",
        obsidianRoot: config.obsidianRoot,
        filesSeen: persistStats.filesSeen,
        filesChanged: persistStats.filesChanged,
        filesDeleted: persistStats.filesDeleted,
        chunksWritten: persistStats.chunksWritten,
        embeddingsWritten: persistStats.embeddingsWritten,
        embeddingProvider: persistStats.embeddingProvider,
        embeddingWarnings: persistStats.embeddingWarnings,
        status:
          persistStats.embeddingsWritten > 0
            ? "persisted_with_embeddings"
            : "persisted_without_embeddings"
      },
      null,
      2
    )
  );
}
