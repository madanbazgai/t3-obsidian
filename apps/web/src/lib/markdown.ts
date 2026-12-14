import { Marked, type Token, type TokenizerExtension, type Tokens } from "marked";

export interface WikilinkToken {
  readonly type: "wikilink";
  readonly raw: string;
  readonly target: string;
  readonly label: string;
}

const wikilinkExtension: TokenizerExtension = {
  name: "wikilink",
  level: "inline",
  start(src) {
    const index = src.indexOf("[[");
    return index === -1 ? undefined : index;
  },
  tokenizer(src) {
    const match = /^\[\[([^[\]\n]+)\]\]/.exec(src);
    if (!match) return undefined;
    const inner = match[1] ?? "";
    const [targetPart, aliasPart] = inner.split("|");
    const target = (targetPart ?? "").trim();
    const label = (aliasPart ?? target).trim();
    if (!target) return undefined;

    return {
      type: "wikilink",
      raw: match[0],
      target,
      label,
    };
  },
};

const markdownEngine = new Marked({
  gfm: true,
  breaks: false,
  extensions: [wikilinkExtension],
});

const CALLOUT_PATTERN = /^\[!([A-Za-z]+)\](?:\s+(.*))?$/;
const SAFE_PROTOCOL_PATTERN = /^(https?:|mailto:|#)/i;
const MAX_TOKEN_CACHE_ENTRIES = 200;
const tokenCache = new Map<string, Token[]>();

export function parseMarkdownTokens(markdown: string, cacheKey?: string): Token[] {
  if (cacheKey) {
    const cached = tokenCache.get(cacheKey);
    if (cached) {
      tokenCache.delete(cacheKey);
      tokenCache.set(cacheKey, cached);
      return cached;
    }
  }

  const tokens = markdownEngine.lexer(markdown);
  if (cacheKey) {
    tokenCache.set(cacheKey, tokens);
    if (tokenCache.size > MAX_TOKEN_CACHE_ENTRIES) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey !== undefined) {
        tokenCache.delete(oldestKey);
      }
    }
  }
  return tokens;
}

export function isWikilinkToken(token: Token): token is WikilinkToken {
  return token.type === "wikilink";
}

export function isSafeHref(href: string | null | undefined): href is string {
  if (!href) return false;
  return SAFE_PROTOCOL_PATTERN.test(href.trim());
}

export interface ParsedCallout {
  readonly title: string;
  readonly firstBodyTokens: Token[];
  readonly restTokens: Token[];
}

export function extractObsidianCallout(token: Tokens.Blockquote): ParsedCallout | null {
  const first = token.tokens[0];
  if (!first || first.type !== "paragraph") return null;

  const paragraph = first as Tokens.Paragraph;
  const firstLine = paragraph.text.split("\n")[0]?.trim() ?? "";
  const match = CALLOUT_PATTERN.exec(firstLine);
  if (!match) return null;

  const kind = match[1] ?? "Note";
  const title = match[2]?.trim() || kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase();
  const restOfFirst = paragraph.text.slice(firstLine.length).replace(/^\r?\n/, "");
  const firstBodyTokens = restOfFirst ? markdownEngine.lexer(restOfFirst) : [];

  return {
    title,
    firstBodyTokens,
    restTokens: token.tokens.slice(1),
  };
}
