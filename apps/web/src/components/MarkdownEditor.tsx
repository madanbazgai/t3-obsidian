"use client";

import { isHtmlFilename, type NoteDocument } from "@t3-obsidian/contracts";
import { Textarea } from "@ui-sdk/react/textarea";
import { useRef, useState } from "react";

const AUTOSAVE_DEBOUNCE_MS = 350;

interface MarkdownEditorProps {
  readonly note: NoteDocument;
  readonly onSave: (path: string, content: string) => void;
}

export function MarkdownEditor({ note, onSave }: MarkdownEditorProps) {
  const [draft, setDraft] = useState(note.rawContent);
  const latestDraftRef = useRef(note.rawContent);
  const lastSavedRef = useRef(note.rawContent);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function flushSave() {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    const pending = latestDraftRef.current;
    if (pending !== lastSavedRef.current) {
      lastSavedRef.current = pending;
      onSave(note.path, pending);
    }
  }

  function handleChange(next: string) {
    setDraft(next);
    latestDraftRef.current = next;
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      flushSave();
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  return (
    <div className="mx-auto flex min-h-full max-w-[660px] flex-col px-11 py-10">
      <Textarea
        autoFocus
        aria-label={isHtmlFilename(note.path) ? "Edit HTML content" : "Edit markdown content"}
        autoResize
        spellCheck={false}
        value={draft}
        onValueChange={handleChange}
        onBlur={flushSave}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            flushSave();
            event.currentTarget.blur();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            flushSave();
          }
        }}
        className="vault-editor min-h-[calc(100vh-5rem)] w-full resize-none border-0 bg-transparent p-0 font-mono text-[0.9rem] leading-[1.72] text-[var(--ui-foreground)] shadow-none outline-none focus-visible:outline-none"
      />
    </div>
  );
}
