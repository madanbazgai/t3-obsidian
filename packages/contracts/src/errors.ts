import * as Schema from "effect/Schema";

export const VaultErrorCode = Schema.Literals([
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "OUTSIDE_ROOT",
  "SYMLINK_FORBIDDEN",
  "INVALID_PATH",
  "UNSUPPORTED_FILE",
  "IO_ERROR",
]);
export type VaultErrorCode = typeof VaultErrorCode.Type;

export const VaultApiError = Schema.Struct({
  code: VaultErrorCode,
  message: Schema.String,
  path: Schema.optionalKey(Schema.String),
});
export type VaultApiError = typeof VaultApiError.Type;

export class VaultError extends Schema.TaggedError<VaultError>()("VaultError", {
  code: VaultErrorCode,
  detail: Schema.String,
  path: Schema.optionalKey(Schema.String),
}) {
  override get message(): string {
    return this.detail;
  }

  toPayload(): VaultApiError {
    if (this.path !== undefined) {
      return { code: this.code, message: this.detail, path: this.path };
    }
    return { code: this.code, message: this.detail };
  }
}

export const isVaultError = Schema.is(VaultError);
export const decodeVaultApiError = Schema.decodeUnknownEffect(VaultApiError);

export function vaultErrorToHttpStatus(code: VaultErrorCode): number {
  switch (code) {
    case "INVALID_PATH":
    case "UNSUPPORTED_FILE":
      return 400;
    case "OUTSIDE_ROOT":
    case "SYMLINK_FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "ALREADY_EXISTS":
      return 409;
    case "IO_ERROR":
      return 500;
  }
}
