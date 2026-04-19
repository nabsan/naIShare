export interface NoteChunkDraft {
  chunkIndex: number;
  headingPath: string;
  content: string;
  tokenEstimate: number;
}

const MAX_CHUNK_CHARACTERS = 1200;

export function chunkMarkdown(markdown: string): NoteChunkDraft[] {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const sections = splitByHeading(normalized);
  const blocks = sections.flatMap((section) =>
    section.content
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter((block) => shouldKeepBlock(block))
      .flatMap((block) => splitLongBlock(block))
      .map((content) => ({
        headingPath: section.headingPath,
        content
      }))
  );

  return blocks.map((block, chunkIndex) => ({
    chunkIndex,
    headingPath: block.headingPath,
    content: block.content,
    tokenEstimate: estimateTokens(block.content)
  }));
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function shouldKeepBlock(block: string): boolean {
  const stripped = block
    .replace(/!\[\[[^\]]+\]\]/g, "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[\[[^\]]+\]\]/g, "")
    .replace(/`{1,3}[^`]+`{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return stripped.length >= 20;
}

function splitLongBlock(block: string): string[] {
  if (block.length <= MAX_CHUNK_CHARACTERS) {
    return [block];
  }

  const sentences = block.split(/(?<=[.!?。！？])\s+/);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence;

    if (candidate.length <= MAX_CHUNK_CHARACTERS) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current.trim());
    }

    current = sentence;
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks.flatMap((chunk) => hardSplit(chunk));
}

function hardSplit(block: string): string[] {
  if (block.length <= MAX_CHUNK_CHARACTERS) {
    return [block];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < block.length) {
    chunks.push(block.slice(start, start + MAX_CHUNK_CHARACTERS).trim());
    start += MAX_CHUNK_CHARACTERS;
  }

  return chunks.filter(Boolean);
}

function splitByHeading(
  markdown: string
): Array<{
  headingPath: string;
  content: string;
}> {
  const lines = markdown.split("\n");
  const headingStack: string[] = [];
  const sections: Array<{ headingPath: string; content: string }> = [];
  let currentBuffer: string[] = [];

  const pushCurrent = (): void => {
    const content = currentBuffer.join("\n").trim();
    if (!content) {
      currentBuffer = [];
      return;
    }

    sections.push({
      headingPath: headingStack.join(" > "),
      content
    });
    currentBuffer = [];
  };

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line);

    if (!headingMatch) {
      currentBuffer.push(line);
      continue;
    }

    pushCurrent();

    const headingHashes = headingMatch[1];
    const headingBody = headingMatch[2];
    if (!headingHashes || !headingBody) {
      continue;
    }

    const depth = headingHashes.length;
    const headingText = headingBody.trim();

    headingStack.splice(depth - 1);
    headingStack[depth - 1] = headingText;
    currentBuffer.push(line);
  }

  pushCurrent();
  return sections;
}
