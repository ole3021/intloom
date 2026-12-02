import type { CompiledLoom } from "@intloom/loom-sdk/framework";

export type CheckOptions = Readonly<Record<string, never>>;
export type BuildOptions = Readonly<Record<string, never>>;
export interface CompilerIssue {
  readonly code: string;
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly path?: readonly (string | number)[];
  readonly suggestion?: string;
}
export type Issues = readonly [CompilerIssue, ...CompilerIssue[]];
export type CheckResult =
  | { readonly passed: true }
  | { readonly passed: false; readonly issues: Issues };
export type BuildResult =
  | {
      readonly built: true;
      readonly outputDir: string;
      readonly loomJson: CompiledLoom;
    }
  | { readonly built: false; readonly issues: Issues };
