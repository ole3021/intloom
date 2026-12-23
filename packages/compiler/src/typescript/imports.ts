import { readFile } from "node:fs/promises";
import { findPackageJSON, isBuiltin } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { satisfies } from "semver";
import { z } from "zod";
import { type DynamicImport, init, parse } from "es-module-lexer";
import {
  createScanner,
  SyntaxKind,
  tokenIsIdentifierOrKeyword,
} from "typescript/unstable/ast";
import type { CompilerIssue } from "../contracts.ts";
import type { SourceMetadata } from "../source/read.ts";
import {
  importPackageName,
  isWithin,
  selfReferenceIssue,
} from "../source/resolve.ts";

function invalidJsonAttributes(code: string, imported: DynamicImport): boolean {
  if (imported.attributesStart < 0) return true;
  const options = code.slice(imported.attributesStart, imported.importEnd - 1);
  const scanner = createScanner(true, undefined, options);
  const first = scanner.scan();
  if (first === SyntaxKind.EndOfFile) return true;

  // The lexer locates dynamic options but leaves their values to JavaScript.
  // Only inspect plain object literals. An expression can supply valid attributes.
  function readObject<T>(
    start: SyntaxKind,
    readValue: (token: SyntaxKind) => T | undefined,
  ): Map<string, T> | undefined {
    if (start !== SyntaxKind.OpenBraceToken) return;
    const fields = new Map<string, T>();
    let token = scanner.scan();
    while (token !== SyntaxKind.CloseBraceToken) {
      if (
        token !== SyntaxKind.StringLiteral &&
        !tokenIsIdentifierOrKeyword(token)
      )
        return;
      const key = scanner.getTokenValue();
      if (scanner.scan() !== SyntaxKind.ColonToken) return;
      const value = readValue(scanner.scan());
      if (value === undefined) return;
      fields.set(key, value);
      token = scanner.scan();
      if (token === SyntaxKind.CommaToken) token = scanner.scan();
      else if (token !== SyntaxKind.CloseBraceToken) return;
    }
    return fields;
  }

  const fields = readObject(first, (start) =>
    readObject(start, (token) =>
      token === SyntaxKind.StringLiteral ||
      token === SyntaxKind.NoSubstitutionTemplateLiteral
        ? scanner.getTokenValue()
        : undefined,
    ),
  );
  if (!fields) return false;
  let end = scanner.scan();
  if (end === SyntaxKind.CommaToken) end = scanner.scan();
  if (end !== SyntaxKind.EndOfFile) return false;
  const attributes = fields.get("with");
  return attributes?.size !== 1 || attributes.get("type") !== "json";
}

const identity = z.object({ name: z.string(), version: z.string() });

export async function checkImports(
  metadata: SourceMetadata,
  stage: string,
  modules: readonly string[],
  sourceFiles: ReadonlyMap<string, string>,
  diagnostics: CompilerIssue[],
): Promise<void> {
  await init;
  const checked = new Set<string>();
  for (const file of modules) {
    const source = sourceFiles.get(file) ?? relative(stage, file);
    const code = await readFile(file, "utf8");
    const [imports] = parse(code);
    for (const imported of imports) {
      const specifier = imported.specifier;
      if (specifier == null || (imported.type === "dynamic" && imported.glob))
        continue;
      if (isBuiltin(specifier)) {
        if (
          ["fs", "fs/promises", "child_process"].includes(
            specifier.replace(/^node:/, ""),
          )
        )
          diagnostics.push({
            code: "UNMANAGED_CAPABILITY",
            file: source,
            message: `Import '${specifier}' must use the corresponding Kernel context capability instead`,
            suggestion:
              "Use context.fs for files or context.process for managed commands.",
          });
        continue;
      }
      if (specifier.startsWith(".")) {
        const target = resolve(dirname(file), specifier);
        if (!isWithin(stage, target))
          diagnostics.push({
            code: "EXTERNAL_MODULE",
            file: source,
            message: `Local import '${specifier}' escapes the built package`,
          });
        else {
          try {
            await readFile(target);
          } catch {
            diagnostics.push({
              code: "MISSING_IMPORT",
              file: source,
              message: `Local import '${specifier}' is missing from the built package`,
              suggestion:
                "Check the path and use a .ts or .mts implementation for local code.",
            });
            continue;
          }
          if (
            imported.type === "dynamic" &&
            specifier.endsWith(".json") &&
            invalidJsonAttributes(code, imported)
          )
            diagnostics.push({
              code: "INVALID_IMPORT_ATTRIBUTES",
              file: source,
              message: `Dynamic import of '${specifier}' requires the JSON import attribute.`,
              suggestion: `Use import(${JSON.stringify(specifier)}, { with: { type: "json" } }).`,
            });
        }
      } else {
        const name = importPackageName(specifier);
        const spec = metadata.dependencies.get(name);
        if (name === metadata.package.name)
          diagnostics.push(
            selfReferenceIssue(source, specifier, "Runtime import"),
          );
        else if (!spec)
          diagnostics.push({
            code: "UNDECLARED_DEPENDENCY",
            file: source,
            message: `Import '${specifier}' must be declared as a runtime package dependency`,
            suggestion: `Add '${name}' to dependencies in package.json and install it.`,
          });
        else if (spec.range !== null && !checked.has(name)) {
          checked.add(name);
          let packageFile: string | undefined;
          try {
            packageFile = findPackageJSON(name, pathToFileURL(file));
          } catch (error) {
            if (
              (error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND"
            )
              throw error;
          }
          if (!packageFile) continue;
          const installed = identity.safeParse(
            JSON.parse(await readFile(packageFile, "utf8")),
          );
          if (!installed.success) continue;
          const actual = installed.data;
          if (
            actual.name !== spec.name ||
            !satisfies(actual.version, spec.range)
          )
            diagnostics.push({
              code: "DEPENDENCY_VERSION_MISMATCH",
              file: "package.json",
              path: ["dependencies", name],
              message: `'${name}' declares '${metadata.package.dependencies?.[name]}' but resolves to ${actual.name}@${actual.version}.`,
              suggestion:
                "Install the declared dependency or update its version in package.json.",
            });
        }
      }
    }
  }
}
