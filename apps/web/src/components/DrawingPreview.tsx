import { useAtomValue } from "@effect/atom-react";
import type { NoteDocument } from "@t3-obsidian/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";

const previewAtom = Atom.family((note: NoteDocument) =>
  Atom.make((get) =>
    Effect.tryPromise(async () => {
      const { renderDrawing } = await import("../lib/drawing.ts");
      return renderDrawing(note);
    }).pipe(
      Effect.map((result) => {
        if (!result) return null;
        const url = URL.createObjectURL(result.blob);
        get.addFinalizer(() => URL.revokeObjectURL(url));
        return { url, missing: result.missing };
      }),
    ),
  ).pipe(Atom.setIdleTTL("30 seconds")),
);

export function DrawingPreview({ note }: { note: NoteDocument }) {
  const preview = useAtomValue(previewAtom(note));
  if (preview._tag !== "Success" || !preview.value) {
    return (
      <p className="p-12 text-center text-sm" role="status">
        {preview._tag === "Failure"
          ? "Couldn’t preview this Excalidraw file."
          : preview._tag === "Success"
            ? "This drawing is empty."
            : "Loading drawing…"}
      </p>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-5">
      <img
        src={preview.value.url}
        alt={note.displayName}
        className="min-h-0 h-full w-full object-contain"
      />
      {preview.value.missing && (
        <p className="text-sm" role="status">
          Some linked images are unavailable.
        </p>
      )}
    </div>
  );
}
