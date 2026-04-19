import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import fg from "fast-glob";

import { chunkMarkdown, type NoteChunkDraft } from "./chunking.js";
import { parseMarkdownDocument } from "./frontmatter.js";

export interface VaultNote {
  absolutePath: string;
  relativePath: string;
  title: string;
  markdown: string;
  fileHash: string;
  mtime: Date;
  frontmatter: Record<string, unknown>;
  tags: string[];
  chunks: NoteChunkDraft[];
}

export async function scanVault(obsidianRoot: string): Promise<VaultNote[]> {
  const entries = await fg("**/*.md", {
    cwd: obsidianRoot,
    absolute: true,
    onlyFiles: true
  });

  const results: VaultNote[] = [];

  for (const absolutePath of entries) {
    const markdown = await readFile(absolutePath, "utf8");
    const info = await stat(absolutePath);
    const relativePath = normalizeRelativePath(path.relative(obsidianRoot, absolutePath));
    const parsed = parseMarkdownDocument(markdown);

    results.push({
      absolutePath,
      relativePath,
      title: path.basename(absolutePath, ".md"),
      markdown,
      fileHash: createHash("sha256").update(markdown).digest("hex"),
      mtime: info.mtime,
      frontmatter: parsed.frontmatter,
      tags: parsed.tags,
      chunks: chunkMarkdown(parsed.content)
    });
  }

  return results;
}

function normalizeRelativePath(value: string): string {
  return value.split(path.sep).join("/");
}
