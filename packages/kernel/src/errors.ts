import type { JsonValue } from "@intloom/loom-sdk/framework";
import { z } from "zod";

export const errorType = z.enum([
  "load",
  "validation",
  "execution",
  "authorization",
  "cancelled",
  "internal",
]);
export type LoomErrorType = z.infer<typeof errorType>;

export interface LoomErrorOptions extends ErrorOptions {
  readonly details?: Readonly<Record<string, JsonValue>> | undefined;
  readonly info?: string | undefined;
}

export interface LoomErrorData {
  readonly type: LoomErrorType;
  readonly message: string;
  readonly cause?:
    | { readonly name: string; readonly message?: string | undefined }
    | undefined;
  readonly details?: Readonly<Record<string, JsonValue>> | undefined;
  readonly info?: string | undefined;
}

export const loomErrorDataSchema: z.ZodType<LoomErrorData> = z.strictObject({
  type: errorType,
  message: z.string().min(1),
  cause: z
    .strictObject({ name: z.string(), message: z.string().optional() })
    .optional(),
  details: z.record(z.string(), z.json()).optional(),
  info: z.string().optional(),
});

export class LoomError extends Error {
  override readonly name = "LoomError";
  readonly details?: Readonly<Record<string, JsonValue>>;
  readonly info?: string;

  constructor(
    readonly type: LoomErrorType,
    message: string,
    options: LoomErrorOptions = {},
  ) {
    super(message, "cause" in options ? { cause: options.cause } : undefined);
    if (options.details !== undefined) this.details = options.details;
    if (options.info !== undefined) this.info = options.info;
  }
}

export function toErrorData(error: LoomError): LoomErrorData {
  const { type, message, cause, details, info } = error;
  return {
    type,
    message,
    ...(cause instanceof Error
      ? { cause: { name: cause.name, message: cause.message } }
      : cause !== undefined
        ? { cause: { name: typeof cause } }
        : {}),
    ...(details === undefined ? {} : { details }),
    ...(info === undefined ? {} : { info }),
  };
}

export function fromErrorData(error: LoomErrorData): LoomError {
  const { type, message, cause, ...options } = error;
  if (!cause) return new LoomError(type, message, options);
  const original = new Error(cause.message);
  original.name = cause.name;
  return new LoomError(type, message, { ...options, cause: original });
}
