import type { CompilerIssue } from "./contracts.ts";
import { spawn } from "node:child_process";
import { readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { createRequire, isBuiltin } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { init, parse } from "es-module-lexer";
import type { Project } from "./project/read.ts";
import {
  importPackageName,
  isWithin,
  type ResolvedReference,
  selfReferenceIssue,
} from "./project/resolve.ts";

export async function runProcess(
  file: string,
  args: readonly string[],
  cwd: string,
): Promise<{ code: number; output: string }> {
  return new Promise((done, reject) => {
    const child = spawn(file, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => done({ code: code ?? 1, output }));
  });
}

export async function emittedModules(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await emittedModules(path)));
    else if (/\.(?:js|mjs)$/.test(entry.name)) files.push(path);
  }
  return files.sort();
}

async function additionalJavaScriptRoots(
  root: string,
  stage: string,
  scratch: string,
  declarations: readonly string[],
): Promise<string[]> {
  if (!declarations.length) return [];
  await init;
  const realRoot = await realpath(root);
  const roots = new Set<string>();
  const seen = new Set<string>();
  const exists = async (file: string): Promise<boolean> => {
    try {
      return (await stat(file)).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return false;
    }
  };
  const imports = async (file: string): Promise<string[]> =>
    parse(await readFile(file, "utf8"))[0].flatMap((item) =>
      item.specifier?.startsWith(".") &&
      !("typeOnly" in item && item.typeOnly) &&
      !(item.type === "dynamic" && (item.glob || item.probablyTypeOnly))
        ? [item.specifier]
        : [],
    );
  const visit = async (source: string): Promise<void> => {
    const real = await realpath(source);
    if (
      seen.has(real) ||
      !isWithin(realRoot, real) ||
      [relative(root, source), relative(realRoot, real)].some((local) =>
        local.replaceAll("\\", "/").split("/").includes("node_modules"),
      )
    )
      return;
    seen.add(real);
    if (
      /\.(?:js|mjs)$/.test(source) &&
      (await exists(
        source.replace(/\.mjs$/, ".d.mts").replace(/\.js$/, ".d.ts"),
      ))
    )
      roots.add(source);
    for (const specifier of await imports(source)) {
      const target = resolve(dirname(source), specifier);
      if (
        !isWithin(root, target) ||
        !/\.(?:ts|mts|js|mjs)$/.test(target) ||
        /\.d\.[cm]?ts$/.test(target)
      )
        continue;
      const typescript = target
        .replace(/\.mjs$/, ".mts")
        .replace(/\.js$/, ".ts");
      const next = (await exists(typescript)) ? typescript : target;
      if (await exists(next)) await visit(next);
    }
  };
  for (const module of await emittedModules(stage)) {
    if (isWithin(join(stage, basename(scratch)), module)) continue;
    for (const specifier of await imports(module)) {
      const target = resolve(dirname(module), specifier);
      if (
        !/\.(?:js|mjs)$/.test(target) ||
        !isWithin(stage, target) ||
        (await exists(target))
      )
        continue;
      const local = relative(stage, target).replaceAll("\\", "/");
      const declaration = local
        .replace(/\.mjs$/, ".d.mts")
        .replace(/\.js$/, ".d.ts");
      if (
        declarations.includes(declaration) &&
        (await exists(join(root, local)))
      )
        await visit(join(root, local));
    }
  }
  return [...roots];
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
  );
}

export function typeScriptIssues(
  result: { code: number; output: string },
  cwd: string,
): CompilerIssue[] {
  const issues: CompilerIssue[] = [];
  for (const diagnostic of result.output.trim().split(/\r?\n(?=\S)/)) {
    const match = /^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/s.exec(
      diagnostic,
    );
    if (match)
      issues.push({
        code: match[4] as string,
        message: match[5] as string,
        file: resolve(cwd, match[1] as string),
        line: Number(match[2]),
        column: Number(match[3]),
      });
    else if (/^error TS\d+:/.test(diagnostic))
      issues.push({ code: "TYPESCRIPT", message: diagnostic });
  }
  if (!issues.length)
    issues.push({
      code: "TYPESCRIPT",
      message: `TypeScript exited with code ${result.code}`,
    });
  return issues;
}

export async function compile(
  project: Project,
  scratch: string,
  stage: string,
  entry: ResolvedReference,
  agent: ResolvedReference | undefined,
  fromEntryInput: ResolvedReference | undefined,
  diagnostics: CompilerIssue[],
) {
  const assertion = join(scratch, "entry-check.ts");
  const sourceImport = (ref: ResolvedReference) =>
    JSON.stringify(relative(scratch, ref.source).replaceAll("\\", "/"));
  const sdk = fileURLToPath(
    import.meta.resolve("@intloom/loom-sdk/framework"),
  ).replaceAll("\\", "/");
  const lines = [
    `import type { AgentDefinition, CheckedEntry, LoomInput, LoomSchema, LoomSchemaOutput, WorkflowDefinition } from ${JSON.stringify(sdk)};`,
  ];
  const assertionFields = new Map<number, string>();
  function addAssertion(field: string, ...statements: string[]) {
    for (const statement of statements) {
      lines.push(statement);
      assertionFields.set(lines.length, field);
    }
  }
  addAssertion(
    "entry",
    `import * as entryModule from ${sourceImport(entry)};`,
    `const entry = entryModule[${JSON.stringify(entry.export)}];`,
    "type PublicInput = typeof entry extends WorkflowDefinition<infer I> ? I : typeof entryModule extends { inputSchema: infer S extends LoomSchema } ? LoomSchemaOutput<S> : LoomInput;",
    `const checked: CheckedEntry<typeof entry, PublicInput, ${Boolean(fromEntryInput)}> = entry; void checked;`,
  );
  if (fromEntryInput)
    addAssertion(
      "fromEntryInput",
      `import * as adapter from ${sourceImport(fromEntryInput)};`,
      `const transform: (this: void, ...args: never[]) => unknown = adapter[${JSON.stringify(fromEntryInput.export)}]; void transform;`,
    );
  if (agent)
    addAssertion(
      "agent",
      `import * as agentModule from ${sourceImport(agent)};`,
      `const mainAgent: AgentDefinition = agentModule[${JSON.stringify(agent.export)}]; void mainAgent;`,
    );
  await writeFile(assertion, lines.join("\n"));
  const authorConfig = join(project.root, "tsconfig.json");
  let hasConfig = true;
  try {
    await readFile(authorConfig);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    hasConfig = false;
  }
  const config = join(scratch, "tsconfig.json");
  const configuration = {
    ...(hasConfig ? { extends: authorConfig } : {}),
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2022", "DOM"],
      module: "NodeNext",
      moduleResolution: "NodeNext",
      noCheck: false,
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      verbatimModuleSyntax: true,
      skipLibCheck: true,
      ...(!hasConfig ? { types: [] } : {}),
      allowJs: true,
      checkJs: true,
      rootDir: project.root,
      outDir: stage,
      declarationDir: stage,
      noEmit: false,
      emitDeclarationOnly: false,
      noEmitOnError: true,
      declaration: true,
      declarationMap: false,
      sourceMap: true,
      inlineSources: true,
      inlineSourceMap: false,
      sourceRoot: "",
      mapRoot: "",
      incremental: false,
      composite: false,
      rewriteRelativeImportExtensions: true,
    },
    files: [
      ...new Set(
        [entry.source, agent?.source, fromEntryInput?.source, assertion].filter(
          (file) => file !== undefined,
        ),
      ),
    ],
    include: [],
    exclude: [],
  };
  await writeFile(config, JSON.stringify(configuration));
  let result = await runTypeScript(config, project.root, "--explainFiles");
  if (result.code === 0) {
    const root = await realpath(project.root);
    const collectDeclarations = async (output: string): Promise<string[]> => {
      const declarations: string[] = [];
      for (const file of output.trim().split(/\r?\n/)) {
        if (!/^\S.*\.d\.[cm]?ts$/.test(file)) continue;
        const source = await realpath(resolve(project.root, file));
        const local = relative(root, source).replaceAll("\\", "/");
        if (
          isWithin(root, source) &&
          !isWithin(dirname(sdk), source) &&
          !local.split("/").includes("node_modules")
        )
          declarations.push(local);
      }
      return declarations;
    };
    const declarations = await collectDeclarations(result.output);
    const additional = await additionalJavaScriptRoots(
      project.root,
      stage,
      scratch,
      declarations,
    );
    if (!additional.length) return { declarations, explanation: result.output };
    // A declaration sidecar hides its JavaScript implementation from tsc's graph.
    configuration.files.push(...additional);
    await writeFile(config, JSON.stringify(configuration));
    result = await runTypeScript(config, project.root, "--explainFiles");
    if (result.code === 0) {
      const declarations = await collectDeclarations(result.output);
      return { declarations, explanation: result.output };
    }
  }
  for (const issue of typeScriptIssues(result, project.root)) {
    if (issue.file === assertion)
      diagnostics.push({
        code: issue.code,
        file: join(project.root, "loom.yaml"),
        path: [assertionFields.get(Number(issue.line)) ?? "entry"],
        message: `Loom declaration contract: ${issue.message}`,
      });
    else diagnostics.push(issue);
  }
  return undefined;
}

export async function checkImports(
  project: Project,
  stage: string,
  modules: readonly string[],
  sourceFiles: ReadonlyMap<string, string>,
  diagnostics: CompilerIssue[],
): Promise<void> {
  await init;
  const dependencies = {
    ...project.package.dependencies,
    ...project.package.optionalDependencies,
    ...project.package.peerDependencies,
  };
  for (const file of modules) {
    const source = sourceFiles.get(file) ?? relative(stage, file);
    const [imports] = parse(await readFile(file, "utf8"));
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
            });
          }
        }
      } else {
        const name = importPackageName(specifier);
        if (name === project.package.name)
          diagnostics.push(
            selfReferenceIssue(source, specifier, "Runtime import"),
          );
        else if (!name || !Object.hasOwn(dependencies, name))
          diagnostics.push({
            code: "UNDECLARED_DEPENDENCY",
            file: source,
            message: `Import '${specifier}' must be declared as a runtime package dependency`,
          });
      }
    }
  }
}
