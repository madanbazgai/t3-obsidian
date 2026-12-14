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

export const decodeVaultTreeResponse = Schema.decodeUnknownEffect(VaultTreeResponse);
export const decodeNoteDocument = Schema.decodeUnknownEffect(NoteDocument);
export const decodeVaultEvent = Schema.decodeUnknownEffect(VaultEvent);
export const decodeHealthResponse = Schema.decodeUnknownEffect(HealthResponse);
