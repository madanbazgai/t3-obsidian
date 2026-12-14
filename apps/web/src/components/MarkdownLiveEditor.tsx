"use client";

import type { NoteDocument, VaultFileNode } from "@t3-obsidian/contracts";
import { Textarea } from "@ui-sdk/react/textarea";
import { useRef, useState } from "react";
import {
  joinMarkdownBlocks,
  splitMarkdownBlocks,
  type MarkdownBlock,
} from "../lib/markdownBlocks.ts";
import { MarkdownBlockView } from "./MarkdownPreview.tsx";

const AUTOSAVE_DEBOUNCE_MS = 350;

interface LiveBlock extends MarkdownBlock {
  readonly id: string;
}

interface MarkdownLiveEditorProps {
  readonly note: NoteDocument;
  readonly files: readonly VaultFileNode[];
  readonly onSave: (path: string, content: string) => void;
  readonly onOpenNote: (path: string) => void;
  readonly onPrefetchNote?: (path: string) => void;
}

let nextLiveBlockId = 0;

function allocateLiveBlockId(): string {
  nextLiveBlockId += 1;
  return `live-block-${nextLiveBlockId}`;
}

function withBlockIds(blocks: readonly MarkdownBlock[]): LiveBlock[] {
  return blocks.map((block) => ({ ...block, id: allocateLiveBlockId() }));
}

function isOnFirstLine(value: string, selectionStart: number): boolean {
  const firstBreak = value.indexOf("\n");
  return firstBreak === -1 || selectionStart <= firstBreak;
}

function isOnLastLine(value: string, selectionEnd: number): boolean {
  const lastBreak = value.lastIndexOf("\n");
  return lastBreak === -1 || selectionEnd > lastBreak;
}

function FrontmatterBlockPreview({
  frontmatter,
  rawText,
}: {
  readonly frontmatter: NoteDocument["frontmatter"];
  readonly rawText: string;
}) {
  const hasMeta = frontmatter.tags.length > 0 || Boolean(frontmatter.updated);
  if (!hasMeta) {
    return (
      <div className="mb-3 rounded-md border border-[var(--ui-border)] bg-[var(--vault-sidebar-bg)] px-3 py-1.5 font-mono text-xs text-[var(--ui-muted-foreground)]">
        {rawText.split("\n")[1] || "Properties"}
      </div>
    );
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5">
      {frontmatter.tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center rounded-full bg-[var(--vault-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--vault-accent)]"
        >
          #{tag}
        </span>
      ))}
      {frontmatter.updated ? (
        <span className="inline-flex items-center rounded-full border border-[var(--ui-border)] bg-[var(--vault-sidebar-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ui-muted-foreground)]">
          {frontmatter.updated}
        </span>
      ) : null}
    </div>
  );
}

export function MarkdownLiveEditor({
  note,
  files,
  onSave,
  onOpenNote,
  onPrefetchNote,
}: MarkdownLiveEditorProps) {
  const [blocks, setBlocks] = useState<LiveBlock[]>(() =>
    withBlockIds(splitMarkdownBlocks(note.rawContent)),
  );
  const [activeId, setActiveId] = useState<string | null>(() =>
    note.rawContent.trim().length === 0 ? (blocks[0]?.id ?? null) : null,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const latestRawRef = useRef(note.rawContent);
  const lastSavedRef = useRef(note.rawContent);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function flushSave() {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    const pending = latestRawRef.current;
    if (pending !== lastSavedRef.current) {
      lastSavedRef.current = pending;
      onSave(note.path, pending);
    }
  }

  function scheduleSave(nextRaw: string) {
    latestRawRef.current = nextRaw;
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      flushSave();
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  function handleBlockChange(blockId: string, nextText: string) {
    const nextBlocks = blocks.map((block) =>
      block.id === blockId ? { ...block, text: nextText } : block,
    );
    setBlocks(nextBlocks);
    scheduleSave(joinMarkdownBlocks(nextBlocks));
  }

  function commitAndResplit(nextActiveIndex: number | null) {
    flushSave();
    const resplit = withBlockIds(splitMarkdownBlocks(latestRawRef.current));
    setBlocks(resplit);
    if (nextActiveIndex === null) {
      setActiveId(null);
      return;
    }
    const clamped = Math.max(0, Math.min(nextActiveIndex, resplit.length - 1));
    setActiveId(resplit[clamped]?.id ?? null);
  }

  function activateBlock(blockId: string) {
    if (activeId === blockId) return;
    flushSave();
    setActiveId(blockId);
  }

  function handleBottomAreaClick() {
    flushSave();
    const last = blocks[blocks.length - 1];
    if (last && last.text.trim() === "") {
      setActiveId(last.id);
      return;
    }
    const appended: LiveBlock = {
      id: allocateLiveBlockId(),
      kind: "markdown",
      text: "",
      separator: "",
    };
    const nextBlocks = blocks.map((block, index) =>
      index === blocks.length - 1 && !block.separator.includes("\n\n")
        ? { ...block, separator: "\n\n" }
        : block,
    );
    const updated = [...nextBlocks, appended];
    setBlocks(updated);
    latestRawRef.current = joinMarkdownBlocks(updated);
    setActiveId(appended.id);
  }

  return (
    <div
      ref={containerRef}
      data-live-editor="true"
      className="mx-auto flex min-h-full max-w-[660px] flex-col px-8 py-10 sm:px-11"
    >
      {blocks.map((block, index) => {
        const isActive = block.id === activeId;
        if (isActive) {
          return (
            <div key={block.id} className="mb-3 -ml-3 border-l-2 border-[var(--vault-accent)] pl-3">
              <Textarea
                autoFocus
                aria-label="Edit active markdown block"
                autoResize
                spellCheck={false}
                value={block.text}
                onValueChange={(nextText) => handleBlockChange(block.id, nextText)}
                onBlur={(event) => {
                  const nextTarget = event.relatedTarget;
                  if (nextTarget instanceof Node && containerRef.current?.contains(nextTarget)) {
                    flushSave();
                    return;
                  }
                  commitAndResplit(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    commitAndResplit(null);
                    return;
                  }
                  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                    event.preventDefault();
                    flushSave();
                    return;
                  }
                  const target = event.currentTarget;
                  if (
                    event.key === "ArrowUp" &&
                    !event.shiftKey &&
                    index > 0 &&
                    target.selectionStart === target.selectionEnd &&
                    isOnFirstLine(target.value, target.selectionStart)
                  ) {
                    event.preventDefault();
                    activateBlock(blocks[index - 1]!.id);
                    return;
                  }
                  if (
                    event.key === "ArrowDown" &&
                    !event.shiftKey &&
                    index < blocks.length - 1 &&
                    target.selectionStart === target.selectionEnd &&
                    isOnLastLine(target.value, target.selectionEnd)
                  ) {
                    event.preventDefault();
                    activateBlock(blocks[index + 1]!.id);
                  }
                }}
                className="vault-editor min-h-[1.72em] w-full resize-none border-0 bg-transparent p-0 font-mono text-[0.9rem] leading-[1.72] text-[var(--ui-foreground)] shadow-none outline-none focus-visible:outline-none"
              />
            </div>
          );
        }

        return (
          <div
            key={block.id}
            tabIndex={-1}
            data-live-block-index={index}
            onClick={(event) => {
              const target = event.target as HTMLElement | null;
              if (target?.closest("a, input")) return;
              activateBlock(block.id);
            }}
            className="cursor-text rounded-sm outline-none transition-colors hover:bg-[var(--ui-muted)]/35"
          >
            {block.kind === "frontmatter" ? (
              <FrontmatterBlockPreview frontmatter={note.frontmatter} rawText={block.text} />
            ) : block.text.trim().length > 0 ? (
              <MarkdownBlockView
                content={block.text}
                cacheKey={`live:${note.path}:${block.id}:${block.text}`}
                files={files}
                onOpenNote={onOpenNote}
                onPrefetchNote={onPrefetchNote}
              />
            ) : (
              <div className="min-h-6" />
            )}
          </div>
        );
      })}

      <div
        aria-hidden="true"
        onClick={handleBottomAreaClick}
        className="min-h-32 flex-1 cursor-text"
      />
    </div>
  );
}
