import type { NoteFrontmatter } from "@t3-obsidian/contracts";
import * as YAML from "yaml";

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function toFrontmatterValue(value: unknown): string | string[] | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (Array.isArray(value)) {
    const items = value
      .map((entry) => {
        if (typeof entry === "string") return entry.trim();
        if (typeof entry === "number" || typeof entry === "boolean") return String(entry);
        return "";
      })
      .filter((entry) => entry.length > 0);
    return items;
  }
  return undefined;
}

export function parseFrontmatter(rawContent: string): {
  readonly frontmatter: NoteFrontmatter;
  readonly body: string;
} {
  const match = FRONTMATTER_PATTERN.exec(rawContent);
  if (!match) {
    return {
      frontmatter: { tags: [], properties: {} },
      body: rawContent,
    };
  }

  const yamlSource = match[1] ?? "";
  const body = rawContent.slice(match[0].length);
  const properties: Record<string, string | string[]> = {};

  let parsed: unknown;
  try {
    parsed = YAML.parse(yamlSource);
  } catch {
    return {
      frontmatter: { tags: [], properties: {} },
      body,
    };
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [key, rawValue] of Object.entries(parsed as Record<string, unknown>)) {
      const normalized = toFrontmatterValue(rawValue);
      if (normalized !== undefined) {
        properties[key] = normalized;
      }
    }
  }

  const rawTags = properties.tags;
  const tagList = Array.isArray(rawTags)
    ? rawTags
    : typeof rawTags === "string"
      ? rawTags.split(/[,\s]+/).filter(Boolean)
      : [];

  const tags = tagList.map((tag) => (tag.startsWith("#") ? tag.slice(1) : tag)).filter(Boolean);
  const updatedProp = properties.updated ?? properties.date;
  const updated =
    typeof updatedProp === "string" && updatedProp.length > 0 ? updatedProp : undefined;

  const frontmatter: NoteFrontmatter =
    updated !== undefined ? { tags, updated, properties } : { tags, properties };

  return { frontmatter, body };
}
