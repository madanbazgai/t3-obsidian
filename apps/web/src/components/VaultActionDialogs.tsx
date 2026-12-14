"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useState } from "react";

export type NamePromptState =
  | { readonly kind: "new-file"; readonly parentFolder: string }
  | { readonly kind: "new-folder"; readonly parentFolder: string }
  | {
      readonly kind: "rename";
      readonly entryType: "file" | "folder";
      readonly path: string;
      readonly currentName: string;
    };

export interface DeletePromptState {
  readonly entryType: "file" | "folder";
  readonly path: string;
  readonly name: string;
}

interface NamePromptFormProps {
  readonly prompt: NamePromptState;
  readonly onSubmitName: (value: string) => Promise<string | null>;
}

function NamePromptForm({ prompt, onSubmitName }: NamePromptFormProps) {
  const initialValue = prompt.kind === "rename" ? prompt.currentName : "";
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const title =
    prompt.kind === "new-file"
      ? "New file"
      : prompt.kind === "new-folder"
        ? "New folder"
        : `Rename ${prompt.entryType}`;

  const description =
    prompt.kind === "rename"
      ? `Current path: ${prompt.path}`
      : prompt.parentFolder
        ? `Location: ${prompt.parentFolder}/`
        : "Location: Vault root";

  const fieldLabel =
    prompt.kind === "new-file"
      ? "File name"
      : prompt.kind === "new-folder"
        ? "Folder name"
        : "New name";

  const placeholder =
    prompt.kind === "new-file"
      ? "Untitled note"
      : prompt.kind === "new-folder"
        ? "New folder"
        : prompt.currentName;

  const submitLabel = prompt.kind === "rename" ? "Rename" : "Create";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Please enter a name.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const err = await onSubmitName(trimmed);
    setSubmitting(false);
    if (err) {
      setError(err);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
      <div className="flex flex-col gap-1">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="text-xs text-[var(--ui-muted-foreground)]">
          {description}
        </DialogDescription>
      </div>
      <Field name="entryName" invalid={error !== null}>
        <FieldLabel>{fieldLabel}</FieldLabel>
        <Input
          value={value}
          onValueChange={(next) => {
            setValue(next);
            if (error) setError(null);
          }}
          placeholder={placeholder}
          autoFocus
        />
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
      <div className="flex items-center justify-end gap-2">
        <DialogClose>Cancel</DialogClose>
        <Button type="submit" data-variant="solid" disabled={submitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

interface VaultActionDialogsProps {
  readonly namePrompt: NamePromptState | null;
  readonly deletePrompt: DeletePromptState | null;
  readonly onCloseNamePrompt: () => void;
  readonly onSubmitNamePrompt: (prompt: NamePromptState, value: string) => Promise<string | null>;
  readonly onCloseDeletePrompt: () => void;
  readonly onConfirmDelete: (prompt: DeletePromptState) => Promise<void>;
}

export function VaultActionDialogs({
  namePrompt,
  deletePrompt,
  onCloseNamePrompt,
  onSubmitNamePrompt,
  onCloseDeletePrompt,
  onConfirmDelete,
}: VaultActionDialogsProps) {
  const promptKey = namePrompt
    ? namePrompt.kind === "rename"
      ? `rename:${namePrompt.path}`
      : `${namePrompt.kind}:${namePrompt.parentFolder}`
    : "closed";

  return (
    <>
      <Dialog
        open={namePrompt !== null}
        onOpenChange={(open) => {
          if (!open) onCloseNamePrompt();
        }}
      >
        <DialogBackdrop />
        <DialogContent className="vault-action-dialog">
          {namePrompt ? (
            <NamePromptForm
              key={promptKey}
              prompt={namePrompt}
              onSubmitName={(value) => onSubmitNamePrompt(namePrompt, value)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletePrompt !== null}
        onOpenChange={(open, details) => {
          if (!open) {
            const target = deletePrompt;
            onCloseDeletePrompt();
            if (details.returnValue === "confirm" && target) {
              void onConfirmDelete(target);
            }
          }
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent className="vault-action-dialog">
          {deletePrompt ? (
            <>
              <div className="flex flex-col gap-1.5">
                <AlertDialogTitle>Delete {deletePrompt.name}?</AlertDialogTitle>
                <AlertDialogDescription className="text-xs text-[var(--ui-muted-foreground)]">
                  {deletePrompt.entryType === "folder"
                    ? `This permanently deletes the folder "${deletePrompt.path}" and all notes inside it from disk.`
                    : `This permanently deletes "${deletePrompt.path}" from disk.`}
                </AlertDialogDescription>
              </div>
              <div className="flex items-center justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose
                  value="confirm"
                  data-variant="destructive"
                  data-agent-confirm={`Permanently deletes ${deletePrompt.path} from disk`}
                >
                  Delete permanently
                </AlertDialogClose>
              </div>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
