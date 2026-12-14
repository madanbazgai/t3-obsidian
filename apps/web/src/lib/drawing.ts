import type { NoteDocument } from "@t3-obsidian/contracts";
import LZString from "lz-string";

export function parseDrawing(source: string) {
  const block =
    /^#{1,2} Drawing[ \t]*\r?\n\s*```(compressed-json|json)[ \t]*\r?\n([\s\S]*?)^```/im.exec(
      source,
    );
  const body = block?.[2] ?? source;
  const json =
    block?.[1]?.toLowerCase() === "compressed-json"
      ? LZString.decompressFromBase64(body.replace(/\s/g, ""))
      : body;
  const scene = JSON.parse(json);
  if (!Array.isArray(scene?.elements)) throw new Error("Invalid drawing");
  return scene;
}

export async function renderDrawing(note: NoteDocument) {
  const scene = parseDrawing(note.rawContent);
  if (!scene.elements.some((element: { isDeleted?: boolean }) => !element.isDeleted)) return null;
  Object.assign(window, {
    EXCALIDRAW_ASSET_PATH: import.meta.env.DEV
      ? "/node_modules/@excalidraw/excalidraw/dist/prod/"
      : "/excalidraw/",
  });
  const { exportToSvg, getNonDeletedElements, restoreElements } =
    await import("@excalidraw/excalidraw");
  const elements = getNonDeletedElements(restoreElements(scene.elements, null));
  const files = Object.create(null);
  let missing = false;
  for (const element of elements) {
    if (element.type !== "image" || !element.fileId) continue;
    const id = element.fileId;
    const dataURL = note.drawingImages?.[id] ?? scene.files?.[id]?.dataURL;
    const mime =
      typeof dataURL === "string" &&
      /^data:(image\/(?:png|jpeg|gif|webp|svg\+xml));base64,/i.exec(dataURL);
    if (mime) files[id] = { id, dataURL, mimeType: mime[1], created: 0 };
    else missing = true;
  }
  const svg = await exportToSvg({
    elements,
    files,
    renderEmbeddables: false,
    appState: {
      exportBackground: true,
      viewBackgroundColor: scene.appState?.viewBackgroundColor ?? "#ffffff",
    },
  });
  return {
    blob: new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }),
    missing,
  };
}
