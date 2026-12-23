import { spawn } from "node:child_process";
import { readdir, realpath, writeFile } from "node:fs/promises";
import { createRequire, findPackageJSON } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CompilerIssue } from "../contracts.ts";
import {
  isPrivateSourcePath,
  isWithin,
  packagePath,
  realpathIfPresent,
} from "../source/resolve.ts";
import type { SourcePackage } from "../source/package.ts";
import { entryAssertions } from "./assertions.ts";
import { typeScriptIssues } from "./diagnostics.ts";

export async function runProcess(
  file: string,
  args: readonly string[],
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number; output: string }> {
  return new Promise((done, reject) => {
    const child = spawn(file, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const output =
        code === 0 ? stdout : [stdout, stderr].filter(Boolean).join("\n");
      done({ code: code ?? 1, output });
    });
  });
}

export function runTypeScript(
  config: string,
  cwd: string,
  ...options: string[]
) {
  const require = createRequire(import.meta.url);
  const tsc = join(
    dirname(require.resolve("typescript/package.json")),
    "bin/tsc",
  );
  return runProcess(
    process.execPath,
    [tsc, "-p", config, "--pretty", "false", "--locale", "en", ...options],
    cwd,
    { ...process.env, PWD: cwd },
  );
}

export async function emittedModules(directory: string): Promise<string[]> {
  const files = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return files
    .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

export const compilerOptions = {
  target: "ES2022",
  lib: ["ES2022", "DOM"],
  module: "NodeNext",
  strict: true,
  exactOptionalPropertyTypes: true,
  noUncheckedIndexedAccess: true,
  verbatimModuleSyntax: true,
};

export async function compile(
  sourcePackage: SourcePackage,
  scratch: string,
  stage: string,
  diagnostics: CompilerIssue[],
) {
  const { root } = sourcePackage;
  const assertion = join(scratch, "entry-check.ts");
  // CheckedEntry uses unique symbols. Resolve it from the same SDK as the author's entry.
  const framework = "@intloom/loom-sdk/framework";
  let sdk = packagePath(fileURLToPath(import.meta.resolve(framework)));
  if (sourcePackage.package.dependencies?.["@intloom/loom-sdk"]) {
    try {
      if (findPackageJSON("@intloom/loom-sdk", pathToFileURL(assertion)))
        sdk = framework;
    } catch (error) {
      // A plain object entry can be checked without an installed author SDK.
      if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND")
        throw error;
    }
  }
  const { source, assertionFields } = entryAssertions(
    sdk,
    scratch,
    sourcePackage,
  );
  await writeFile(assertion, source);
  const config = join(scratch, "tsconfig.json");
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: {
        ...compilerOptions,
        types: sourcePackage.declaresNodeTypes ? ["node"] : [],
        rootDir: root,
        outDir: stage,
        skipLibCheck: true,
        noEmitOnError: true,
        declaration: true,
        sourceMap: true,
        inlineSources: true,
        rewriteRelativeImportExtensions: true,
      },
      files: [assertion],
    }),
  );
  // The assertions import all modules in the Loom declaration, including a separate adapter.
  const result = await runTypeScript(config, root, "--listFiles");
  if (result.code !== 0) {
    for (const issue of typeScriptIssues(result, root)) {
      if (issue.file === assertion) {
        diagnostics.push({
          code: issue.code,
          file: "loom.yaml",
          path: assertionFields.get(Number(issue.line)) ?? ["entry"],
          message: `Loom declaration contract: ${issue.message}`,
          suggestion:
            "Check the selected export, public input and adapter against the target component.",
        });
      } else diagnostics.push(issue);
    }
    return;
  }
  const output = join(root, "dist");
  const realOutput = await realpathIfPresent(output);
  for (const file of result.output.split(/\r?\n/)) {
    if (!/\.(?:[cm]?[tj]sx?|json)$/i.test(file)) continue;
    const input = resolve(root, file);
    const local = packagePath(relative(root, input));
    if (!isWithin(root, input) || local.split("/").includes("node_modules"))
      continue;
    const actual = await realpath(input);
    if (local === "package.json" || local === "loom.json") {
      diagnostics.push({
        code: "RESERVED_IMPORT",
        file: input,
        message: `The root ${local} is generated during build and cannot be imported as source data.`,
        suggestion:
          "Move the data to a separate file such as settings.json and import that file.",
      });
    } else if (isWithin(output, input) || isWithin(realOutput, actual)) {
      let field = sourcePackage.agent?.source === input ? ["agent"] : undefined;
      for (const [id, source] of Object.entries(sourcePackage.entries)) {
        const key = (["entry", "mapInput"] as const).find(
          (key) => source[key]?.source === input,
        );
        if (key)
          field = sourcePackage.declaration.entries
            ? ["entries", id, key]
            : [key];
      }
      diagnostics.push({
        code: "OUTPUT_AS_INPUT",
        ...(field ? { file: "loom.yaml", path: field } : { file: input }),
        message: `Compiler input '${local}' is inside the source directory's dist folder. Each successful build replaces this directory.`,
        suggestion: "Move the input outside dist and update the reference.",
      });
    } else if (!isWithin(root, actual)) {
      diagnostics.push({
        code: "EXTERNAL_MODULE",
        file: input,
        message: `Local input '${local}' resolves outside the Loom package.`,
        suggestion:
          "Move the file inside the Loom or import a declared package dependency.",
      });
    } else if (actual !== input || isPrivateSourcePath(local)) {
      diagnostics.push({
        code: "INVALID_RESOURCE",
        file: input,
        message:
          "Local inputs cannot use symbolic links or private source paths.",
        suggestion:
          "Import a regular file using its exact path inside the Loom.",
      });
    } else if (!/\.(?:m?ts|json)$/.test(local) || /\.d\.m?ts$/.test(local)) {
      diagnostics.push({
        code: "UNSUPPORTED_SOURCE",
        file: input,
        message:
          "Only .ts and .mts implementations are supported as local source modules.",
        suggestion:
          "Move local types and implementations to TypeScript source. Compiler generates the declarations.",
      });
    }
  }
}
