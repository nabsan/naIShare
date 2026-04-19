import matter from "gray-matter";

export interface ParsedFrontmatter {
  frontmatter: Record<string, unknown>;
  content: string;
  tags: string[];
}

export function parseMarkdownDocument(markdown: string): ParsedFrontmatter {
  const parsed = matter(markdown);
  const frontmatter = sanitizeFrontmatter(parsed.data);
  const tags = extractTags(parsed.content, frontmatter);

  return {
    frontmatter,
    content: parsed.content.trim(),
    tags
  };
}

function sanitizeFrontmatter(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  return JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
}

function extractTags(
  markdownContent: string,
  frontmatter: Record<string, unknown>
): string[] {
  const tags = new Set<string>();

  const frontmatterTags = frontmatter["tags"];
  if (typeof frontmatterTags === "string") {
    tags.add(normalizeTag(frontmatterTags));
  } else if (Array.isArray(frontmatterTags)) {
    for (const tag of frontmatterTags) {
      if (typeof tag === "string") {
        tags.add(normalizeTag(tag));
      }
    }
  }

  const inlineTags = markdownContent.match(/(^|\s)#([a-zA-Z0-9_/\-]+)/g) ?? [];
  for (const match of inlineTags) {
    const rawTag = match.trim().split("#")[1];
    if (rawTag) {
      tags.add(normalizeTag(rawTag));
    }
  }

  return [...tags].filter(Boolean).sort();
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#/, "").toLowerCase();
}

