export interface MarkdownBlock {
  readonly kind: "frontmatter" | "markdown";
  readonly text: string;
  readonly separator: string;
}

const HEADING_PATTERN = /^#{1,6}\s/;
const HR_PATTERN = /^(?:\*{3,}|-{3,}|_{3,})\s*$/;
const FENCE_OPEN_PATTERN = /^\s*(`{3,}|~{3,})/;

function splitIntoLinesWithEndings(raw: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "\n") {
      lines.push(raw.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < raw.length) {
    lines.push(raw.slice(start));
  }
  return lines;
}

function stripLineEnding(line: string): { readonly body: string; readonly ending: string } {
  if (line.endsWith("\r\n")) {
    return { body: line.slice(0, -2), ending: "\r\n" };
  }
  if (line.endsWith("\n")) {
    return { body: line.slice(0, -1), ending: "\n" };
  }
  return { body: line, ending: "" };
}

function splitTrailingNewlines(chunk: string): {
  readonly text: string;
  readonly separator: string;
} {
  let end = chunk.length;
  while (end > 0 && (chunk[end - 1] === "\n" || chunk[end - 1] === "\r")) {
    end -= 1;
  }
  return { text: chunk.slice(0, end), separator: chunk.slice(end) };
}

export function splitMarkdownBlocks(raw: string): MarkdownBlock[] {
  if (raw.length === 0) {
    return [{ kind: "markdown", text: "", separator: "" }];
  }

  const lines = splitIntoLinesWithEndings(raw);
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  // Capture leading YAML frontmatter as its own editable block.
  if (lines[0] !== undefined && stripLineEnding(lines[0]).body === "---") {
    let closeIndex = -1;
    for (let i = 1; i < lines.length; i += 1) {
      if (stripLineEnding(lines[i]!).body === "---") {
        closeIndex = i;
        break;
      }
    }
    if (closeIndex !== -1) {
      let endIndex = closeIndex + 1;
      while (endIndex < lines.length && stripLineEnding(lines[endIndex]!).body.trim() === "") {
        endIndex += 1;
      }
      const chunk = lines.slice(0, endIndex).join("");
      const { text, separator } = splitTrailingNewlines(chunk);
      blocks.push({ kind: "frontmatter", text, separator });
      index = endIndex;
    }
  }

  while (index < lines.length) {
    const firstLine = lines[index]!;
    const firstBody = stripLineEnding(firstLine).body;

    // Leading blank lines before any block stay attached cleanly.
    if (firstBody.trim() === "") {
      let endIndex = index + 1;
      while (endIndex < lines.length && stripLineEnding(lines[endIndex]!).body.trim() === "") {
        endIndex += 1;
      }
      const sep = lines.slice(index, endIndex).join("");
      const prev = blocks[blocks.length - 1];
      if (prev) {
        blocks[blocks.length - 1] = { ...prev, separator: prev.separator + sep };
      } else {
        blocks.push({ kind: "markdown", text: "", separator: sep });
      }
      index = endIndex;
      continue;
    }

    // Fenced code blocks stay atomic even across internal blank lines.
    const fenceMatch = FENCE_OPEN_PATTERN.exec(firstBody);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1]![0]!;
      const fenceLen = fenceMatch[1]!.length;
      const closePattern = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      let endIndex = index + 1;
      while (endIndex < lines.length) {
        const body = stripLineEnding(lines[endIndex]!).body;
        endIndex += 1;
        if (closePattern.test(body)) break;
      }
      while (endIndex < lines.length && stripLineEnding(lines[endIndex]!).body.trim() === "") {
        endIndex += 1;
      }
      const { text, separator } = splitTrailingNewlines(lines.slice(index, endIndex).join(""));
      blocks.push({ kind: "markdown", text, separator });
      index = endIndex;
      continue;
    }

    // Single-line headings and horizontal rules become individual blocks.
    if (HEADING_PATTERN.test(firstBody) || HR_PATTERN.test(firstBody)) {
      let endIndex = index + 1;
      while (endIndex < lines.length && stripLineEnding(lines[endIndex]!).body.trim() === "") {
        endIndex += 1;
      }
      const { text, separator } = splitTrailingNewlines(lines.slice(index, endIndex).join(""));
      blocks.push({ kind: "markdown", text, separator });
      index = endIndex;
      continue;
    }

    // Regular paragraphs, lists, tables, and blockquotes stay grouped until a blank line, heading, fence, or HR.
    let endIndex = index + 1;
    while (endIndex < lines.length) {
      const body = stripLineEnding(lines[endIndex]!).body;
      if (
        body.trim() === "" ||
        HEADING_PATTERN.test(body) ||
        HR_PATTERN.test(body) ||
        FENCE_OPEN_PATTERN.test(body)
      ) {
        break;
      }
      endIndex += 1;
    }
    while (endIndex < lines.length && stripLineEnding(lines[endIndex]!).body.trim() === "") {
      endIndex += 1;
    }
    const { text, separator } = splitTrailingNewlines(lines.slice(index, endIndex).join(""));
    blocks.push({ kind: "markdown", text, separator });
    index = endIndex;
  }

  return blocks.length > 0 ? blocks : [{ kind: "markdown", text: "", separator: "" }];
}

export function joinMarkdownBlocks(blocks: readonly MarkdownBlock[]): string {
  return blocks.map((block) => `${block.text}${block.separator}`).join("");
}
