import { loadAppConfig } from "./config/env.js";
import { runIngestCommand } from "./ingest/runner.js";
import { startMcpServer } from "./mcp/server.js";
import { runSearchCommand } from "./search/runner.js";

async function main(): Promise<void> {
  const config = loadAppConfig();
  const command = process.argv[2] ?? "print-config";

  switch (command) {
    case "print-config":
      console.log(
        JSON.stringify(
          {
            ...config,
            database: {
              ...config.database,
              password: redact(config.database.password)
            },
            embeddings: {
              ...config.embeddings,
              openai: {
                ...config.embeddings.openai,
                apiKey: redact(config.embeddings.openai.apiKey)
              }
            }
          },
          null,
          2
        )
      );
      return;
    case "ingest":
      await runIngestCommand(config);
      return;
    case "search":
      await runSearchCommand(config, process.argv.slice(3));
      return;
    case "mcp":
      await startMcpServer(config);
      return;
    default:
      console.error(`Unknown command: ${command}`);
      process.exitCode = 1;
  }
}

function redact(value: string): string {
  if (!value) {
    return "";
  }

  return "***";
}

void main();
