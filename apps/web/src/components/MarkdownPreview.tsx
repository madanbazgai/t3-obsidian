"use client";

import type { NoteDocument, VaultFileNode } from "@t3-obsidian/contracts";
import type { Token, Tokens } from "marked";
import type { ReactNode } from "react";
import {
  extractObsidianCallout,
  isSafeHref,
  isWikilinkToken,
  parseMarkdownTokens,
} from "../lib/markdown.ts";
import { resolveWikilinkTarget } from "../lib/vaultTree.ts";

interface MarkdownPreviewProps {
  readonly note: NoteDocument | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly files: readonly VaultFileNode[];
  readonly onOpenNote: (path: string) => void;
  readonly onPrefetchNote?: (path: string) => void;
}

interface RenderContext {
  readonly files: readonly VaultFileNode[];
  readonly onOpenNote: (path: string) => void;
  readonly onPrefetchNote?: ((path: string) => void) | undefined;
}

function makeKeyAllocator(prefix: string): (signature: string) => string {
  const counts = new Map<string, number>();
  return (signature: string) => {
    const next = (counts.get(signature) ?? 0) + 1;
    counts.set(signature, next);
    return `${prefix}:${signature}:${next}`;
  };
}

function renderInlineTokens(
  tokens: readonly Token[] | undefined,
  ctx: RenderContext,
  keyPrefix: string,
): ReactNode[] {
  if (!tokens) return [];
  const nextKey = makeKeyAllocator(keyPrefix);

  return tokens.map((token) => {
    const key = nextKey(`${token.type}:${token.raw.slice(0, 24)}`);

    if (isWikilinkToken(token)) {
      const resolved = resolveWikilinkTarget(token.target, ctx.files);
      return (
        <a
          key={key}
          href={resolved ? `#${encodeURIComponent(resolved)}` : "#"}
          className="vault-wikilink"
          onPointerEnter={() => {
            if (resolved) ctx.onPrefetchNote?.(resolved);
          }}
          onClick={(event) => {
            event.preventDefault();
            if (resolved) {
              ctx.onOpenNote(resolved);
            }
          }}
        >
          {token.label}
        </a>
      );
    }

    switch (token.type) {
      case "text": {
        const textToken = token as Tokens.Text;
        return textToken.tokens ? (
          <span key={key}>{renderInlineTokens(textToken.tokens, ctx, key)}</span>
        ) : (
          textToken.text
        );
      }
      case "strong": {
        const strongToken = token as Tokens.Strong;
        return <strong key={key}>{renderInlineTokens(strongToken.tokens, ctx, key)}</strong>;
      }
      case "em": {
        const emToken = token as Tokens.Em;
        return <em key={key}>{renderInlineTokens(emToken.tokens, ctx, key)}</em>;
      }
      case "del": {
        const delToken = token as Tokens.Del;
        return <del key={key}>{renderInlineTokens(delToken.tokens, ctx, key)}</del>;
      }
      case "codespan": {
        const codeToken = token as Tokens.Codespan;
        return <code key={key}>{codeToken.text}</code>;
      }
      case "br":
        return <br key={key} />;
      case "escape": {
        const escToken = token as Tokens.Escape;
        return escToken.text;
      }
      case "link": {
        const linkToken = token as Tokens.Link;
        const href = isSafeHref(linkToken.href) ? linkToken.href : undefined;
        return (
          <a
            key={key}
            href={href}
            title={linkToken.title ?? undefined}
            target={href?.startsWith("#") ? undefined : "_blank"}
            rel={href?.startsWith("#") ? undefined : "noreferrer"}
          >
            {renderInlineTokens(linkToken.tokens, ctx, key)}
          </a>
        );
      }
      case "image": {
        const imgToken = token as Tokens.Image;
        if (!isSafeHref(imgToken.href)) return imgToken.text;
        return (
          <img
            key={key}
            src={imgToken.href}
            alt={imgToken.text}
            title={imgToken.title ?? undefined}
            loading="lazy"
          />
        );
      }
      case "html":
        return (token as Tokens.HTML).raw;
      default:
        return "raw" in token && typeof token.raw === "string" ? token.raw : null;
    }
  });
}

function renderBlockTokens(
  tokens: readonly Token[],
  ctx: RenderContext,
  keyPrefix: string,
): ReactNode[] {
  const nextKey = makeKeyAllocator(keyPrefix);

  return tokens.map((token) => {
    const key = nextKey(`${token.type}:${token.raw.slice(0, 24)}`);

    switch (token.type) {
      case "space":
        return null;

      case "heading": {
        const heading = token as Tokens.Heading;
        const children = renderInlineTokens(heading.tokens, ctx, key);
        switch (heading.depth) {
          case 1:
            return <h1 key={key}>{children}</h1>;
          case 2:
            return <h2 key={key}>{children}</h2>;
          case 3:
            return <h3 key={key}>{children}</h3>;
          case 4:
            return <h4 key={key}>{children}</h4>;
          case 5:
            return <h5 key={key}>{children}</h5>;
          default:
            return <h6 key={key}>{children}</h6>;
        }
      }

      case "paragraph": {
        const paragraph = token as Tokens.Paragraph;
        return <p key={key}>{renderInlineTokens(paragraph.tokens, ctx, key)}</p>;
      }

      case "code": {
        const code = token as Tokens.Code;
        return (
          <pre key={key}>
            <code className={code.lang ? `language-${code.lang}` : undefined}>{code.text}</code>
          </pre>
        );
      }

      case "blockquote": {
        const quote = token as Tokens.Blockquote;
        const callout = extractObsidianCallout(quote);
        if (callout) {
          return (
            <div key={key} className="vault-callout">
              <div className="vault-callout-title">{callout.title}</div>
              {renderBlockTokens(callout.firstBodyTokens, ctx, `${key}:body`)}
              {renderBlockTokens(callout.restTokens, ctx, `${key}:rest`)}
            </div>
          );
        }
        return <blockquote key={key}>{renderBlockTokens(quote.tokens, ctx, key)}</blockquote>;
      }

      case "list": {
        const list = token as Tokens.List;
        const isTaskList = list.items.some((item) => item.task);
        const nextItemKey = makeKeyAllocator(`${key}:li`);
        const listItems = list.items.map((item) => {
          const itemKey = nextItemKey(item.text.slice(0, 24));
          const nextChildKey = makeKeyAllocator(`${itemKey}:c`);
          const content = item.tokens.map((child) => {
            const childKey = nextChildKey(`${child.type}:${child.raw.slice(0, 16)}`);
            if (child.type === "text") {
              const textChild = child as Tokens.Text;
              return (
                <span key={childKey}>
                  {renderInlineTokens(textChild.tokens ?? [textChild], ctx, childKey)}
                </span>
              );
            }
            return renderBlockTokens([child], ctx, childKey);
          });

          if (item.task) {
            return (
              <li key={itemKey} className="task-list-item">
                <input type="checkbox" checked={Boolean(item.checked)} readOnly tabIndex={-1} />
                <span className={item.checked ? "line-through opacity-65" : undefined}>
                  {content}
                </span>
              </li>
            );
          }
          return <li key={itemKey}>{content}</li>;
        });

        if (list.ordered) {
          return (
            <ol key={key} start={list.start === 1 || list.start === "" ? undefined : list.start}>
              {listItems}
            </ol>
          );
        }
        return (
          <ul key={key} className={isTaskList ? "contains-task-list" : undefined}>
            {listItems}
          </ul>
        );
      }

      case "table": {
        const table = token as Tokens.Table;
        const nextHeaderKey = makeKeyAllocator(`${key}:th`);
        const nextRowKey = makeKeyAllocator(`${key}:tr`);
        const headerColumns = table.header.map((cell, columnIdx) => ({
          cell,
          align: table.align[columnIdx] ?? null,
          key: nextHeaderKey(cell.text.slice(0, 20)),
        }));
        const bodyRows = table.rows.map((row) => {
          const rowKey = nextRowKey(row.map((cell) => cell.text.slice(0, 10)).join("|"));
          const nextCellKey = makeKeyAllocator(`${rowKey}:td`);
          return {
            rowKey,
            cells: row.map((cell, columnIdx) => ({
              cell,
              align: table.align[columnIdx] ?? null,
              key: nextCellKey(cell.text.slice(0, 20)),
            })),
          };
        });

        return (
          <div key={key} className="vault-table-wrap">
            <table>
              <thead>
                <tr>
                  {headerColumns.map((col) => (
                    <th key={col.key} style={col.align ? { textAlign: col.align } : undefined}>
                      {renderInlineTokens(col.cell.tokens, ctx, col.key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((row) => (
                  <tr key={row.rowKey}>
                    {row.cells.map((col) => (
                      <td key={col.key} style={col.align ? { textAlign: col.align } : undefined}>
                        {renderInlineTokens(col.cell.tokens, ctx, col.key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "hr":
        return <hr key={key} />;

      case "text": {
        const text = token as Tokens.Text;
        return <p key={key}>{renderInlineTokens(text.tokens ?? [text], ctx, key)}</p>;
      }

      case "html":
        return <p key={key}>{(token as Tokens.HTML).raw}</p>;

      default:
        return null;
    }
  });
}

export function MarkdownBlockView({
  content,
  cacheKey,
  files,
  onOpenNote,
  onPrefetchNote,
}: {
  readonly content: string;
  readonly cacheKey: string;
  readonly files: readonly VaultFileNode[];
  readonly onOpenNote: (path: string) => void;
  readonly onPrefetchNote?: ((path: string) => void) | undefined;
}) {
  const tokens = parseMarkdownTokens(content, cacheKey);
  return (
    <div className="vault-prose">
      {renderBlockTokens(tokens, { files, onOpenNote, onPrefetchNote }, cacheKey)}
    </div>
  );
}

export function MarkdownPreview({
  note,
  loading,
  error,
  files,
  onOpenNote,
  onPrefetchNote,
}: MarkdownPreviewProps) {
  if (error) {
    return (
      <div className="mx-auto max-w-[660px] px-10 py-12 text-sm text-[var(--ui-destructive)]">
        {error}
      </div>
    );
  }

  if (!note) {
    return (
      <div className="mx-auto max-w-[660px] px-10 py-12 text-sm text-[var(--ui-muted-foreground)]">
        {loading ? "Loading note..." : "Select a Markdown file from the sidebar or press ⌘P."}
      </div>
    );
  }

  const tokens = parseMarkdownTokens(note.content, note.revision);
  const hasMeta = note.frontmatter.tags.length > 0 || Boolean(note.frontmatter.updated);

  return (
    <div className="mx-auto max-w-[660px] px-8 py-10 sm:px-11">
      {hasMeta ? (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {note.frontmatter.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center rounded-full bg-[var(--vault-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--vault-accent)]"
            >
              #{tag}
            </span>
          ))}
          {note.frontmatter.updated ? (
            <span className="inline-flex items-center rounded-full border border-[var(--ui-border)] bg-[var(--vault-sidebar-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ui-muted-foreground)]">
              {note.frontmatter.updated}
            </span>
          ) : null}
        </div>
      ) : null}

      <article className="vault-prose">
        {renderBlockTokens(tokens, { files, onOpenNote, onPrefetchNote }, note.revision)}
      </article>
    </div>
  );
}
