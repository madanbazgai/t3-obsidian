import * as Schema from "effect/Schema";

export const VaultFileNode = Schema.Struct({
  type: Schema.Literal("file"),
  path: Schema.String,
  name: Schema.String,
  displayName: Schema.String,
  folder: Schema.String,
});
export type VaultFileNode = typeof VaultFileNode.Type;

export interface VaultFolderNode {
  readonly type: "folder";
  readonly path: string;
  readonly name: string;
  readonly children: readonly VaultTreeNode[];
}

export type VaultTreeNode = VaultFolderNode | VaultFileNode;

export const VaultFolderNode: Schema.Codec<VaultFolderNode> = Schema.Struct({
  type: Schema.Literal("folder"),
  path: Schema.String,
  name: Schema.String,
  children: Schema.Array(Schema.suspend((): Schema.Codec<VaultTreeNode> => VaultTreeNode)),
});

export const VaultTreeNode: Schema.Codec<VaultTreeNode> = Schema.Union([
  VaultFileNode,
  VaultFolderNode,
]);

export const VaultTreeResponse = Schema.Struct({
  vaultName: Schema.String,
  fileCount: Schema.Finite,
  tree: Schema.Array(VaultTreeNode),
  generatedAt: Schema.String,
});
export type VaultTreeResponse = typeof VaultTreeResponse.Type;

export const NoteFrontmatter = Schema.Struct({
  tags: Schema.Array(Schema.String),
  updated: Schema.optionalKey(Schema.String),
  properties: Schema.Record(
    Schema.String,
    Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  ),
});
export type NoteFrontmatter = typeof NoteFrontmatter.Type;

export const NoteDocument = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  displayName: Schema.String,
  folder: Schema.String,
  content: Schema.String,
  rawContent: Schema.String,
  drawingImages: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  frontmatter: NoteFrontmatter,
  revision: Schema.String,
  updatedAt: Schema.String,
});
export type NoteDocument = typeof NoteDocument.Type;

export const VaultEvent = Schema.Struct({
  type: Schema.Literal("vault.changed"),
  timestamp: Schema.String,
  changedPaths: Schema.Array(Schema.String),
});
export type VaultEvent = typeof VaultEvent.Type;

export const HealthResponse = Schema.Struct({
  ok: Schema.Literal(true),
  vaultName: Schema.String,
});
export type HealthResponse = typeof HealthResponse.Type;

export const SaveNoteRequest = Schema.Struct({
  path: Schema.String,
  content: Schema.String,
});
export type SaveNoteRequest = typeof SaveNoteRequest.Type;

export const CreateFileRequest = Schema.Struct({
  parentFolder: Schema.String,
  name: Schema.String,
  content: Schema.optionalKey(Schema.String),
});
export type CreateFileRequest = typeof CreateFileRequest.Type;

export const CreateFolderRequest = Schema.Struct({
  parentFolder: Schema.String,
  name: Schema.String,
});
export type CreateFolderRequest = typeof CreateFolderRequest.Type;

export const CreateFolderResponse = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
});
export type CreateFolderResponse = typeof CreateFolderResponse.Type;

export const RenameEntryRequest = Schema.Struct({
  path: Schema.String,
  newName: Schema.String,
});
export type RenameEntryRequest = typeof RenameEntryRequest.Type;

export const RenameEntryResponse = Schema.Struct({
  oldPath: Schema.String,
  newPath: Schema.String,
  type: Schema.Literals(["file", "folder"]),
});
export type RenameEntryResponse = typeof RenameEntryResponse.Type;

export const DuplicateFileRequest = Schema.Struct({
  path: Schema.String,
});
export type DuplicateFileRequest = typeof DuplicateFileRequest.Type;

export const DeleteEntryRequest = Schema.Struct({
  path: Schema.String,
});
export type DeleteEntryRequest = typeof DeleteEntryRequest.Type;

export const DeleteEntryResponse = Schema.Struct({
  deletedPath: Schema.String,
  type: Schema.Literals(["file", "folder"]),
});
export type DeleteEntryResponse = typeof DeleteEntryResponse.Type;

export const decodeVaultTreeResponse = Schema.decodeUnknownEffect(VaultTreeResponse);
export const decodeNoteDocument = Schema.decodeUnknownEffect(NoteDocument);
export const decodeVaultEvent = Schema.decodeUnknownEffect(VaultEvent);
export const decodeHealthResponse = Schema.decodeUnknownEffect(HealthResponse);
export const decodeSaveNoteRequest = Schema.decodeUnknownEffect(SaveNoteRequest);
export const decodeCreateFileRequest = Schema.decodeUnknownEffect(CreateFileRequest);
export const decodeCreateFolderRequest = Schema.decodeUnknownEffect(CreateFolderRequest);
export const decodeCreateFolderResponse = Schema.decodeUnknownEffect(CreateFolderResponse);
export const decodeRenameEntryRequest = Schema.decodeUnknownEffect(RenameEntryRequest);
export const decodeRenameEntryResponse = Schema.decodeUnknownEffect(RenameEntryResponse);
export const decodeDuplicateFileRequest = Schema.decodeUnknownEffect(DuplicateFileRequest);
export const decodeDeleteEntryRequest = Schema.decodeUnknownEffect(DeleteEntryRequest);
export const decodeDeleteEntryResponse = Schema.decodeUnknownEffect(DeleteEntryResponse);
